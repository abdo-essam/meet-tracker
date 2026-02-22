// ============================================
//  GOOGLE MEET ATTENDANCE TRACKER v3.1
// ============================================

(function() {
  'use strict';

  var meetingData = {
    meetingCode: '',
    startTime: null,
    endTime: null,
    participants: {},
    isTracking: false,
    lastScan: null
  };

  var scanInterval = null;
  var SCAN_INTERVAL_MS = 5000;
  var extensionValid = true;

  // ─────────────────────────────────
  //  Safe chrome storage wrapper
  // ─────────────────────────────────
  function safeSave(data) {
    try {
      if (!extensionValid) return;
      chrome.storage.local.set(data);
    } catch (e) {
      console.log('[Tracker] Extension context lost. Reload the Meet tab.');
      extensionValid = false;
      if (scanInterval) {
        clearInterval(scanInterval);
        scanInterval = null;
      }
    }
  }

  function safeGet(keys, callback) {
    try {
      if (!extensionValid) return;
      chrome.storage.local.get(keys, callback);
    } catch (e) {
      extensionValid = false;
    }
  }

  // ─────────────────────────────────
  //  Meeting code from URL
  // ─────────────────────────────────
  function getMeetingCode() {
    var match = window.location.pathname.match(/\/([a-z]{3}-[a-z]{4}-[a-z]{3})/);
    return match ? match[1] : 'unknown';
  }

  // ─────────────────────────────────
  //  Is this text junk? (not a name)
  // ─────────────────────────────────
    function isJunk(text) {
    if (!text) return true;
    if (text.length < 3 || text.length > 50) return true;

    // Only numbers
    if (/^\d+$/.test(text)) return true;

    // Material icons: lowercase_underscore
    if (/^[a-z_]+$/.test(text) && text.indexOf('_') !== -1) return true;

    // Special chars
    if (/[<>{}[\]|\\]/.test(text)) return true;

    // Too many words = grabbed a whole section
    if (text.split(' ').length > 6) return true;

    // Must contain at least one letter
    if (!/[a-zA-Z\u0600-\u06FF\u0400-\u04FF]/.test(text)) return true;

    // All UPPERCASE and short = avatar initials (AM, AE, etc.)
    if (/^[A-Z]{1,3}$/.test(text)) return true;

    // Known junk exact matches
    var exactJunk = [
      'Pin', 'Mute', 'Unmute', 'Remove', 'More', 'Cancel',
      'Accept', 'Deny', 'Admit', 'Close', 'Open', 'Share',
      'Stop', 'Start', 'End', 'Leave', 'Join', 'Call',
      'Chat', 'Hand', 'React', 'Record', 'Activities',
      'People', 'Contributors', 'Viewers', 'You',
      'All muted', 'Add people', 'Search for people',
      'Raise hand', 'Lower hand', 'Send a message',
      'Send a reaction', 'Raising your hand',
      'Show everyone', 'Hide everyone',
      'View in a grid', 'View in a sidebar',
      'Auto', 'Tiled', 'Spotlight', 'Sidebar',
      'Host controls', 'Meeting details',
      'Report a problem', 'Report abuse',
      'Keyboard shortcuts', 'Full screen',
      'Apply visual effects', 'Change background',
      'Settings', 'Help', 'Feedback',
      'Lowering your hand', 'Raise your hand',
      'Emoji', 'Like', 'Love', 'Haha', 'Wow', 'Sad',
      'Present now', 'A tab', 'Your entire screen',
      'A window', 'Stop presenting', 'Present',
      'Turn on microphone', 'Turn off microphone',
      'Turn on camera', 'Turn off camera',
      'Leave call', 'End call for everyone',
      'Attachment', 'Send', 'Type a message',
      'Open chat', 'Close chat',
      'Layouts', 'Layout', 'Security',
      'Waiting room', 'Quick access',
      'Lock', 'Unlock'
    ];
    for (var i = 0; i < exactJunk.length; i++) {
      if (text === exactJunk[i]) return true;
    }

    // Contains these phrases → junk
    var junkPhrases = [
      'main screen', 'unmute', 'options for', 'More action',
      'can\'t', 'might still', 'full video', 'your video',
      'Background', 'effects', 'presenting', 'captions',
      'MEETING', 'ASKING', 'Search',
      'Add people', 'IN THE', 'Turn on', 'Turn off',
      'keep_outline', 'mic_off', 'more_vert', 'domain_disabled',
      'frame_person', 'visual_effects', 'push_pin',
      'Meeting host', 'Visitor', 'devices',
      'reaction', 'Raising', 'Lowering',
      'your hand', 'a reaction', 'a message',
      'Send a', 'Report a', 'Apply',
      'entire screen', 'for everyone',
      'shortcuts', 'Keyboard', 'Full screen',
      'visual effect', 'camera', 'microphone',
      'Leave call', 'End call',
      'Quick access', 'Waiting room',
      'Host control', 'Meeting detail',
      'emoji', 'attachment'
    ];
    var lower = text.toLowerCase();
    for (var j = 0; j < junkPhrases.length; j++) {
      if (lower.indexOf(junkPhrases[j].toLowerCase()) !== -1) return true;
    }

    return false;
  }

  // ─────────────────────────────────
  //  Get ONLY this element's own text
  // ─────────────────────────────────
  function getOwnText(el) {
    var text = '';
    var nodes = el.childNodes;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].nodeType === 3) {
        text += nodes[i].textContent;
      }
    }
    return text.trim();
  }

  // ─────────────────────────────────
  //  Is this element inside a button?
  // ─────────────────────────────────
  function isInsideButton(el) {
    var node = el.parentElement;
    var depth = 0;
    while (node && depth < 6) {
      var tag = node.tagName ? node.tagName.toLowerCase() : '';
      var role = node.getAttribute ? (node.getAttribute('role') || '') : '';
      if (tag === 'button' || role === 'button' ||
          role === 'menuitem' || role === 'option' || role === 'toolbar') {
        return true;
      }
      node = node.parentElement;
      depth++;
    }
    return false;
  }

  // ─────────────────────────────────
  //  Clean a name
  // ─────────────────────────────────
  function cleanName(text) {
    if (!text) return '';
    var cleaned = text
      .replace(/\(You\)/gi, '')
      .replace(/\(Host\)/gi, '')
      .replace(/\(Muted\)/gi, '')
      .replace(/\(External\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned;
  }

  // ─────────────────────────────────
  //  GET PARTICIPANTS
  // ─────────────────────────────────
  function getCurrentParticipants() {
    var found = {};

    // ── Source 1: data-self-name (your own name, always clean) ──
    var selfEls = document.querySelectorAll('[data-self-name]');
    for (var i = 0; i < selfEls.length; i++) {
      var selfName = cleanName(selfEls[i].getAttribute('data-self-name'));
      if (selfName.length > 1 && !isJunk(selfName)) {
        found[selfName] = true;
      }
    }

    // ── Source 2: Spans that are NOT inside buttons ──
    var allSpans = document.querySelectorAll('span');
    for (var s = 0; s < allSpans.length; s++) {
      var span = allSpans[s];

      // Skip if inside button
      if (isInsideButton(span)) continue;

      // Skip if has many child elements (container, not a name)
      if (span.querySelectorAll('*').length > 2) continue;

      // Skip if has a role
      var role = span.getAttribute('role');
      if (role === 'button' || role === 'heading' || role === 'link') continue;

      // Get own text only
      var text = getOwnText(span);
      if (!text) continue;

      var name = cleanName(text);
      if (name.length < 2) continue;
      if (isJunk(name)) continue;

      found[name] = true;
    }

    // ── Source 3: data-tooltip on non-button elements ──
    var tooltipEls = document.querySelectorAll('[data-tooltip]');
    for (var t = 0; t < tooltipEls.length; t++) {
      var el = tooltipEls[t];
      var tag = el.tagName ? el.tagName.toLowerCase() : '';
      var elRole = el.getAttribute('role') || '';

      // Skip buttons
      if (tag === 'button' || elRole === 'button' ||
          elRole === 'menuitem' || elRole === 'option') continue;

      var tip = cleanName(el.getAttribute('data-tooltip'));
      if (tip.length > 1 && tip.length < 40 && !isJunk(tip)) {
        found[tip] = true;
      }
    }

    // ── Deduplicate: remove long names that contain shorter ones ──
    var nameList = Object.keys(found);
    var finalNames = new Set();

    for (var n = 0; n < nameList.length; n++) {
      var currentName = nameList[n];
      var skip = false;

      for (var m = 0; m < nameList.length; m++) {
        if (n === m) continue;
        var otherName = nameList[m];

        // If currentName is much longer AND contains otherName → skip currentName
        var lenDiff = currentName.length - otherName.length;
        if (lenDiff > 15) {
          var pos = currentName.indexOf(otherName);
          if (pos !== -1) {
            skip = true;
            break;
          }
        }
      }

      if (!skip) {
        finalNames.add(currentName);
      }
    }

    return finalNames;
  }

  // ─────────────────────────────────
  //  Scan
  // ─────────────────────────────────
  function scanParticipants() {
    if (!meetingData.isTracking) return;
    if (!extensionValid) return;

    var now = new Date();
    var currentNames;

    try {
      currentNames = getCurrentParticipants();
    } catch (e) {
      console.log('[Tracker] Scan error: ' + e.message);
      return;
    }

    meetingData.lastScan = now.toISOString();

    var nameArr = [];
    currentNames.forEach(function(n) { nameArr.push(n); });
    console.log('[Tracker] Found ' + nameArr.length + ': ' + nameArr.join(', '));

    // Process JOINS
    currentNames.forEach(function(name) {
      if (!meetingData.participants[name]) {
        meetingData.participants[name] = {
          name: name,
          firstJoin: now.toISOString(),
          lastSeen: now.toISOString(),
          lastLeave: null,
          totalDurationMs: 0,
          joinCount: 1,
          isCurrentlyHere: true,
          sessions: [{ join: now.toISOString(), leave: null }]
        };
        console.log('[Tracker] ✅ JOINED: ' + name);
      } else {
        var p = meetingData.participants[name];
        if (!p.isCurrentlyHere) {
          p.joinCount++;
          p.isCurrentlyHere = true;
          p.sessions.push({ join: now.toISOString(), leave: null });
          console.log('[Tracker] 🔄 REJOINED: ' + name);
        }
        p.lastSeen = now.toISOString();
      }
    });

    // Process LEAVES
    var allTracked = Object.keys(meetingData.participants);
    for (var i = 0; i < allTracked.length; i++) {
      var pName = allTracked[i];
      var p = meetingData.participants[pName];

      if (p.isCurrentlyHere && !currentNames.has(pName)) {
        p.isCurrentlyHere = false;
        p.lastLeave = now.toISOString();

        var lastSess = p.sessions[p.sessions.length - 1];
        if (lastSess && !lastSess.leave) {
          lastSess.leave = now.toISOString();
          p.totalDurationMs += now.getTime() - new Date(lastSess.join).getTime();
        }
        console.log('[Tracker] ❌ LEFT: ' + pName);
      }
    }

    safeSave({ currentMeeting: meetingData });
  }

  // ─────────────────────────────────
  //  Save
  // ─────────────────────────────────
  function saveData() {
    safeSave({ currentMeeting: meetingData });
  }

  // ─────────────────────────────────
  //  Start
  // ─────────────────────────────────
  function startTracking() {
    if (meetingData.isTracking) return;

    meetingData.meetingCode = getMeetingCode();
    meetingData.startTime = new Date().toISOString();
    meetingData.isTracking = true;
    meetingData.participants = {};
    meetingData.endTime = null;

    scanParticipants();
    scanInterval = setInterval(scanParticipants, SCAN_INTERVAL_MS);

    console.log('[Tracker] 🎬 Started: ' + meetingData.meetingCode);
    saveData();
  }

  // ─────────────────────────────────
  //  Stop
  // ─────────────────────────────────
  function stopTracking() {
    if (!meetingData.isTracking) return;

    meetingData.isTracking = false;
    meetingData.endTime = new Date().toISOString();

    var now = new Date();
    var allP = Object.values(meetingData.participants);
    for (var i = 0; i < allP.length; i++) {
      var p = allP[i];
      if (p.isCurrentlyHere) {
        p.isCurrentlyHere = false;
        p.lastLeave = now.toISOString();
        var s = p.sessions[p.sessions.length - 1];
        if (s && !s.leave) {
          s.leave = now.toISOString();
          p.totalDurationMs += now.getTime() - new Date(s.join).getTime();
        }
      }
    }

    if (scanInterval) {
      clearInterval(scanInterval);
      scanInterval = null;
    }

    saveData();

    safeGet(['meetingHistory'], function(result) {
      var history = result.meetingHistory || [];
      var copy = JSON.parse(JSON.stringify(meetingData));
      copy.savedAt = now.toISOString();
      history.push(copy);
      if (history.length > 50) history = history.slice(-50);
      safeSave({ meetingHistory: history });
    });

    console.log('[Tracker] 🛑 Stopped');
  }

  // ─────────────────────────────────
  //  Detect meeting
  // ─────────────────────────────────
  function isInMeeting() {
    return !!(
      document.querySelector('[data-meeting-code]') ||
      document.querySelector('[data-unresolved-meeting-id]') ||
      document.querySelector('[data-is-muted]') ||
      document.querySelector('[jsname="CQylAd"]') ||
      document.querySelector('.crqnQb') ||
      document.querySelector('video')
    );
  }

  // ─────────────────────────────────
  //  Message listener
  // ─────────────────────────────────
  try {
    chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
      try {
        if (message.action === 'getStatus') {
          sendResponse({
            isTracking: meetingData.isTracking,
            meetingCode: meetingData.meetingCode,
            participantCount: Object.keys(meetingData.participants).length,
            data: meetingData
          });
        }

        if (message.action === 'startTracking') {
          startTracking();
          sendResponse({ success: true });
        }

        if (message.action === 'stopTracking') {
          stopTracking();
          sendResponse({ success: true });
        }

        if (message.action === 'forceScan') {
          if (!meetingData.isTracking) {
            startTracking();
          } else {
            scanParticipants();
          }
          sendResponse({ success: true, data: meetingData });
        }
      } catch (e) {
        console.log('[Tracker] Message error: ' + e.message);
      }

      return true;
    });
  } catch (e) {
    extensionValid = false;
  }

  // ─────────────────────────────────
  //  Init
  // ─────────────────────────────────
  function init() {
    console.log('[Tracker] Loaded v3.1');

    var checkCount = 0;
    var checkMeeting = setInterval(function() {
      checkCount++;
      if (isInMeeting()) {
        clearInterval(checkMeeting);
        console.log('[Tracker] Meeting found, starting in 3s...');
        setTimeout(startTracking, 3000);
      }
      if (checkCount >= 60) {
        clearInterval(checkMeeting);
      }
    }, 2000);

    window.addEventListener('beforeunload', function() {
      if (meetingData.isTracking) stopTracking();
    });

    try {
      var observer = new MutationObserver(function() {
        var text = document.body.innerText || '';
        if (text.indexOf('You left the meeting') !== -1 ||
            text.indexOf('Meeting ended') !== -1 ||
            text.indexOf('The call ended') !== -1) {
          if (meetingData.isTracking) stopTracking();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    } catch (e) {
      console.log('[Tracker] Observer error: ' + e.message);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
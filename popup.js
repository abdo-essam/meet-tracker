// ============================================
//  POPUP LOGIC — NO INLINE HANDLERS
// ============================================

(function() {
  'use strict';

  var currentData = null;
  var refreshTimer = null;

  // ─────────────────────────────────
  //  Init: Attach all event listeners
  // ─────────────────────────────────
  document.addEventListener('DOMContentLoaded', function() {
    // Button listeners
    document.getElementById('startBtn').addEventListener('click', startTracking);
    document.getElementById('stopBtn').addEventListener('click', stopTracking);
    document.getElementById('scanBtn').addEventListener('click', forceScan);
    document.getElementById('csvBtn').addEventListener('click', exportCSV);
    document.getElementById('copyBtn').addEventListener('click', copyReport);
    document.getElementById('jsonBtn').addEventListener('click', exportJSON);
    document.getElementById('clearBtn').addEventListener('click', clearHistory);

    // Load data immediately
    refreshStatus();

    // Auto-refresh every 4 seconds
    refreshTimer = setInterval(refreshStatus, 4000);
  });

  // ─────────────────────────────────
  //  Get status from content script
  // ─────────────────────────────────
  function refreshStatus() {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      var tab = tabs[0];

      if (!tab || !tab.url || tab.url.indexOf('meet.google.com') === -1) {
        setStatus('⚠️ Open a Google Meet tab first', 'status-waiting');
        document.getElementById('startBtn').style.display = 'none';
        document.getElementById('stopBtn').style.display = 'none';
        document.getElementById('tip').textContent = '⚠️ Navigate to a Google Meet to start tracking';
        return;
      }

      chrome.tabs.sendMessage(tab.id, { action: 'getStatus' }, function(response) {
        if (chrome.runtime.lastError || !response) {
          setStatus('⏳ Waiting for meeting to load...', 'status-waiting');
          document.getElementById('startBtn').style.display = 'block';
          document.getElementById('stopBtn').style.display = 'none';
          return;
        }

        currentData = response.data;

        if (response.isTracking) {
          setStatus('🟢 Tracking Active — ' + response.participantCount + ' tracked', 'status-tracking');
          document.getElementById('startBtn').style.display = 'none';
          document.getElementById('stopBtn').style.display = 'block';

          if (response.participantCount > 0) {
            document.getElementById('tip').style.display = 'none';
          }
        } else {
          setStatus('⏸ Not Tracking', 'status-stopped');
          document.getElementById('startBtn').style.display = 'block';
          document.getElementById('stopBtn').style.display = 'none';
        }

        updateMeetingInfo(response.data);
        updateParticipantTable(response.data);
      });
    });

    // Also load history
    loadHistory();
  }

  // ─────────────────────────────────
  //  Set status badge
  // ─────────────────────────────────
  function setStatus(text, className) {
    var el = document.getElementById('status');
    el.textContent = text;
    el.className = 'status ' + className;
  }

  // ─────────────────────────────────
  //  Update meeting info
  // ─────────────────────────────────
  function updateMeetingInfo(data) {
    if (!data || !data.meetingCode) return;

    document.getElementById('code').textContent = data.meetingCode;
    document.getElementById('startTime').textContent =
      data.startTime ? new Date(data.startTime).toLocaleTimeString() : '-';

    // Duration
    var mins = 0;
    if (data.startTime) {
      var end = data.endTime ? new Date(data.endTime).getTime() : Date.now();
      mins = Math.round((end - new Date(data.startTime).getTime()) / 60000);
    }
    document.getElementById('duration').textContent = mins + ' min';

    // Participant count
    var count = Object.keys(data.participants || {}).length;
    document.getElementById('count').textContent = count;
  }

  // ─────────────────────────────────
  //  Update participant table
  // ─────────────────────────────────
  function updateParticipantTable(data) {
    var tbody = document.getElementById('tbody');
    tbody.innerHTML = '';

    if (!data || !data.participants) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-msg">No data yet</td></tr>';
      return;
    }

    var parts = Object.values(data.participants);

    if (parts.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-msg">No participants detected yet.<br>Open 👥 People panel in Meet!</td></tr>';
      return;
    }

    // Sort: here first, then by join time
    parts.sort(function(a, b) {
      if (a.isCurrentlyHere && !b.isCurrentlyHere) return -1;
      if (!a.isCurrentlyHere && b.isCurrentlyHere) return 1;
      return new Date(a.firstJoin).getTime() - new Date(b.firstJoin).getTime();
    });

    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];

      // Calculate live duration
      var dur = p.totalDurationMs || 0;
      if (p.isCurrentlyHere && p.sessions && p.sessions.length > 0) {
        var lastSession = p.sessions[p.sessions.length - 1];
        if (lastSession && !lastSession.leave) {
          dur += Date.now() - new Date(lastSession.join).getTime();
        }
      }
      var durMin = Math.round(dur / 60000);

      // Create row
      var row = document.createElement('tr');

      var nameCell = document.createElement('td');
      var nameStrong = document.createElement('strong');
      nameStrong.textContent = p.name;
      nameCell.appendChild(nameStrong);

      var statusCell = document.createElement('td');
      statusCell.className = p.isCurrentlyHere ? 'status-here' : 'status-left';
      statusCell.textContent = p.isCurrentlyHere ? '🟢 Here' : '🔴 Left';

      var joinCell = document.createElement('td');
      joinCell.textContent = new Date(p.firstJoin).toLocaleTimeString();

      var durCell = document.createElement('td');
      durCell.textContent = durMin + ' min';

      var rejoinCell = document.createElement('td');
      rejoinCell.textContent = p.joinCount;

      row.appendChild(nameCell);
      row.appendChild(statusCell);
      row.appendChild(joinCell);
      row.appendChild(durCell);
      row.appendChild(rejoinCell);

      tbody.appendChild(row);
    }
  }

  // ─────────────────────────────────
  //  Load history
  // ─────────────────────────────────
  function loadHistory() {
    chrome.storage.local.get(['meetingHistory'], function(result) {
      var history = result.meetingHistory || [];
      var container = document.getElementById('historyList');
      container.innerHTML = '';

      if (history.length === 0) {
        container.innerHTML = '<div class="empty-msg">No past meetings yet</div>';
        return;
      }

      var recent = history.slice(-10).reverse();

      for (var i = 0; i < recent.length; i++) {
        createHistoryItem(container, recent[i]);
      }
    });
  }

  function createHistoryItem(container, meeting) {
    var count = Object.keys(meeting.participants || {}).length;
    
    var div = document.createElement('div');
    div.className = 'history-item';

    var title = document.createElement('div');
    title.className = 'history-title';
    title.textContent = '📹 ' + meeting.meetingCode;

    var meta = document.createElement('div');
    meta.className = 'history-meta';
    
    var dateStr = meeting.startTime ? new Date(meeting.startTime).toLocaleString() : 'Unknown';
    meta.textContent = dateStr + ' · ' + count + ' participants';

    div.appendChild(title);
    div.appendChild(meta);

    // Click handler to view old meeting
    div.addEventListener('click', function() {
      currentData = meeting;
      updateMeetingInfo(meeting);
      updateParticipantTable(meeting);
      showToast('Viewing: ' + meeting.meetingCode);
    });

    container.appendChild(div);
  }

  // ─────────────────────────────────
  //  Control: Start/Stop/Scan
  // ─────────────────────────────────
  function startTracking() {
    sendToContent('startTracking', function() {
      showToast('✅ Tracking started!');
      setTimeout(refreshStatus, 500);
    });
  }

  function stopTracking() {
    sendToContent('stopTracking', function() {
      showToast('⏹ Tracking stopped');
      setTimeout(refreshStatus, 500);
    });
  }

  function forceScan() {
    sendToContent('forceScan', function(response) {
      if (response && response.data) {
        currentData = response.data;
        updateMeetingInfo(response.data);
        updateParticipantTable(response.data);
      }
      showToast('🔄 Scan complete');
    });
  }

  function sendToContent(action, callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs[0]) return;
      chrome.tabs.sendMessage(tabs[0].id, { action: action }, function(response) {
        if (chrome.runtime.lastError) {
          showToast('⚠️ Cannot connect to Meet tab');
          return;
        }
        if (callback) callback(response);
      });
    });
  }

  // ─────────────────────────────────
  //  Export CSV
  // ─────────────────────────────────
  function exportCSV() {
    if (!hasData()) return;

    var parts = Object.values(currentData.participants);
    var csv = 'Name,Status,First Join,Last Leave,Duration (min),Times Joined,Sessions\n';

    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var dur = Math.round((p.totalDurationMs || 0) / 60000);

      var sessions = '';
      if (p.sessions) {
        var sParts = [];
        for (var j = 0; j < p.sessions.length; j++) {
          var s = p.sessions[j];
          sParts.push(fmtTime(s.join) + ' - ' + fmtTime(s.leave));
        }
        sessions = sParts.join(' | ');
      }

      csv += '"' + p.name + '",';
      csv += '"' + (p.isCurrentlyHere ? 'Present' : 'Left') + '",';
      csv += '"' + fmtDateTime(p.firstJoin) + '",';
      csv += '"' + fmtDateTime(p.lastLeave) + '",';
      csv += dur + ',';
      csv += p.joinCount + ',';
      csv += '"' + sessions + '"\n';
    }

    downloadFile(
      csv,
      'attendance_' + currentData.meetingCode + '_' + todayStr() + '.csv',
      'text/csv'
    );

    showToast('📥 CSV downloaded!');
  }

  // ─────────────────────────────────
  //  Export JSON
  // ─────────────────────────────────
  function exportJSON() {
    if (!hasData()) return;

    var json = JSON.stringify(currentData, null, 2);
    downloadFile(
      json,
      'attendance_' + currentData.meetingCode + '_' + todayStr() + '.json',
      'application/json'
    );

    showToast('📥 JSON downloaded!');
  }

  // ─────────────────────────────────
  //  Copy Report
  // ─────────────────────────────────
  function copyReport() {
    if (!hasData()) return;

    var parts = Object.values(currentData.participants);

    var txt = '📊 ATTENDANCE REPORT\n';
    txt += 'Meeting: ' + currentData.meetingCode + '\n';
    txt += 'Date: ' + fmtDateTime(currentData.startTime) + '\n';
    txt += 'Participants: ' + parts.length + '\n';
    txt += '────────────────────────────────────────\n\n';

    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var dur = Math.round((p.totalDurationMs || 0) / 60000);
      var icon = p.isCurrentlyHere ? '🟢' : '🔴';
      txt += icon + ' ' + p.name + '\n';
      txt += '   Join: ' + fmtTime(p.firstJoin);
      txt += ' | Leave: ' + fmtTime(p.lastLeave);
      txt += ' | Duration: ' + dur + ' min';
      txt += ' | Rejoins: ' + p.joinCount + '\n\n';
    }

    navigator.clipboard.writeText(txt).then(function() {
      showToast('✅ Report copied to clipboard!');
    }).catch(function() {
      showToast('❌ Failed to copy');
    });
  }

  // ─────────────────────────────────
  //  Clear History
  // ─────────────────────────────────
  function clearHistory() {
    if (confirm('Clear all meeting history?')) {
      chrome.storage.local.remove(['meetingHistory'], function() {
        loadHistory();
        showToast('🗑️ History cleared');
      });
    }
  }

  // ─────────────────────────────────
  //  Helpers
  // ─────────────────────────────────
  function hasData() {
    if (!currentData || !currentData.participants ||
        Object.keys(currentData.participants).length === 0) {
      showToast('⚠️ No data to export!');
      return false;
    }
    return true;
  }

  function fmtTime(iso) {
    if (!iso) return 'N/A';
    return new Date(iso).toLocaleTimeString();
  }

  function fmtDateTime(iso) {
    if (!iso) return 'N/A';
    return new Date(iso).toLocaleString();
  }

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function downloadFile(content, filename, type) {
    var blob = new Blob([content], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function showToast(message) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');

    setTimeout(function() {
      toast.classList.remove('show');
    }, 2500);
  }

})();
// ============================================
//  BACKGROUND SERVICE WORKER
// ============================================

chrome.tabs.onUpdated.addListener(function(tabId, changeInfo, tab) {
  if (tab.url && tab.url.indexOf('meet.google.com') !== -1 && changeInfo.status === 'complete') {
    console.log('[BG] Meet tab detected:', tab.url);
  }
});

chrome.tabs.onRemoved.addListener(function(tabId) {
  console.log('[BG] Tab closed:', tabId);
});
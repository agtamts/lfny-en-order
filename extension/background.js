// 点工具栏图标 = 展开/收起顺序面板
chrome.action.onClicked.addListener((tab) => {
  if (!tab || !tab.id) return;
  chrome.tabs.sendMessage(tab.id, { type: "snl-toggle" }, () => void chrome.runtime.lastError);
});

// Opens the review page for a finished game. Holds no other logic.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'openReview' || sender.id !== chrome.runtime.id || msg.game?.finished !== true) return;
  const key = `game:${msg.game.site}:${msg.game.id}`;
  chrome.storage.session.set({ [key]: msg.game }).then(() => chrome.tabs.create({
    url: chrome.runtime.getURL(`review.html#${key}`),
    index: sender.tab ? sender.tab.index + 1 : undefined,
  }));
});

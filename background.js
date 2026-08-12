// SummarAI — Background Service Worker
// Handles summarization, hardware checks, caching, context menus, engagement

// ─── State ───
let aiSupported = null;
let summaryCache = new Map();

// ─── Initialization ───
chrome.runtime.onInstalled.addListener(async (details) => {
  // Create context menu
  chrome.contextMenus.create({
    id: 'summarai-summarize',
    title: 'Summarize this page with SummarAI',
    contexts: ['page']
  });

  // Initialize storage defaults
  const defaults = {
    feature_flags: {
      ads_enabled: false,
      ad_placement: 'sidebar',
      ad_frequency: 'every_session',
      ad_provider: 'custom'
    },
    settings: {
      default_mode: 'keypoints',
      auto_summarize: false,
      theme: 'system'
    },
    history: [],
    stats: {
      total_summaries: 0,
      install_date: Date.now(),
      last_active: Date.now(),
      weekly_count: 0,
      weekly_start: Date.now(),
      review_prompted: false,
      review_dismissed_until: 0
    },
    onboarding_complete: false
  };

  const existing = await chrome.storage.local.get(null);
  const merged = {};
  for (const [key, val] of Object.entries(defaults)) {
    if (!(key in existing)) merged[key] = val;
  }
  if (Object.keys(merged).length) await chrome.storage.local.set(merged);

  // Open onboarding on first install
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
  }

  // Check AI support
  checkAISupport();
});

// ─── AI Hardware Check ───
async function checkAISupport() {
  try {
    if (typeof self.ai !== 'undefined' && self.ai.summarizer) {
      const capabilities = await self.ai.summarizer.capabilities();
      aiSupported = capabilities.available !== 'no';
      await chrome.storage.local.set({ ai_supported: aiSupported, ai_status: capabilities.available });
    } else {
      aiSupported = false;
      await chrome.storage.local.set({ ai_supported: false, ai_status: 'unavailable' });
    }
  } catch (e) {
    aiSupported = false;
    await chrome.storage.local.set({ ai_supported: false, ai_status: 'error' });
  }
}

// ─── Context Menu Click ───
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'summarai-summarize' && tab?.id) {
    triggerSummarize(tab.id);
  }
});

// ─── Action Click (toolbar icon) ───
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ tabId: tab.id });
});

// ─── Keyboard Command ───
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'summarize' && tab?.id) {
    triggerSummarize(tab.id);
  }
});

async function triggerSummarize(tabId) {
  await chrome.sidePanel.open({ tabId });
  // Small delay to let side panel initialize
  setTimeout(() => {
    chrome.runtime.sendMessage({ type: 'START_SUMMARIZE', tabId });
  }, 500);
}

// ─── Message Handler ───
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'EXTRACT_CONTENT') {
    extractPageContent(msg.tabId).then(sendResponse);
    return true;
  }
  if (msg.type === 'SUMMARIZE') {
    handleSummarize(msg.content, msg.mode, msg.tabId).then(sendResponse);
    return true;
  }
  if (msg.type === 'CHECK_AI') {
    sendResponse({ supported: aiSupported });
    return false;
  }
  if (msg.type === 'GET_STATS') {
    chrome.storage.local.get('stats').then(sendResponse);
    return true;
  }
  if (msg.type === 'SAVE_HISTORY') {
    saveToHistory(msg.entry).then(sendResponse);
    return true;
  }
});

// ─── Content Extraction ───
async function extractPageContent(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        // Try Readability-style extraction
        const article = document.querySelector('article') ||
                        document.querySelector('[role="main"]') ||
                        document.querySelector('main') ||
                        document.querySelector('.post-content, .article-content, .entry-content');

        let title = document.title;
        let content = '';
        let wordCount = 0;

        if (article) {
          content = article.innerText;
        } else {
          // Fallback: grab body text minus nav/footer/aside/header
          const clone = document.body.cloneNode(true);
          ['nav', 'footer', 'aside', 'header', 'script', 'style', 'noscript', '.sidebar', '.menu', '.nav', '.footer', '.header', '.ad', '.advertisement'].forEach(sel => {
            clone.querySelectorAll(sel).forEach(el => el.remove());
          });
          content = clone.innerText;
        }

        // Clean up
        content = content.replace(/\n{3,}/g, '\n\n').trim();
        wordCount = content.split(/\s+/).filter(w => w.length > 0).length;

        return {
          title,
          content,
          wordCount,
          url: window.location.href,
          favicon: document.querySelector('link[rel*="icon"]')?.href || '',
          domain: window.location.hostname
        };
      }
    });

    return results[0]?.result || { error: 'Could not extract content' };
  } catch (e) {
    return { error: `Extraction failed: ${e.message}` };
  }
}

// ─── Summarization Engine ───
async function handleSummarize(content, mode, tabId) {
  if (!content || content.length < 50) {
    return { error: 'Not enough content to summarize' };
  }

  // Check cache
  const cacheKey = `${tabId}-${mode}`;
  if (summaryCache.has(cacheKey)) {
    return { summary: summaryCache.get(cacheKey), cached: true };
  }

  try {
    if (aiSupported) {
      return await aiSummarize(content, mode, cacheKey);
    } else {
      return await extractiveSummarize(content, mode, cacheKey);
    }
  } catch (e) {
    // Fallback to extractive on AI failure
    try {
      return await extractiveSummarize(content, mode, cacheKey);
    } catch (e2) {
      return { error: `Summarization failed: ${e2.message}` };
    }
  }
}

// ─── AI Summarization (Chrome Built-in) ───
async function aiSummarize(content, mode, cacheKey) {
  const modeConfig = {
    keypoints: { type: 'key-points', format: 'markdown', length: 'medium' },
    executive: { type: 'headline', format: 'plain-text', length: 'long' },
    tldr: { type: 'tl;dr', format: 'plain-text', length: 'short' },
    custom: { type: 'key-points', format: 'markdown', length: 'medium' }
  };

  const config = modeConfig[mode] || modeConfig.keypoints;
  const summarizer = await self.ai.summarizer.create(config);

  // Truncate content if too long (API has limits)
  const maxLen = 15000;
  const truncated = content.length > maxLen ? content.slice(0, maxLen) + '\n[Content truncated]' : content;

  const summary = await summarizer.summarize(truncated);
  summaryCache.set(cacheKey, summary);

  // Update stats
  await updateStats();

  return { summary, method: 'ai' };
}

// ─── Extractive Fallback Summarizer ───
async function extractiveSummarize(content, mode, cacheKey) {
  const sentences = content
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .filter(s => s.length > 20 && s.length < 500)
    .map(s => s.trim());

  if (sentences.length === 0) {
    return { error: 'Could not extract meaningful sentences' };
  }

  let summary;
  switch (mode) {
    case 'tldr':
      summary = sentences.slice(0, 2).join(' ');
      break;
    case 'keypoints':
      summary = selectKeyPoints(sentences, 5).map(s => `• ${s}`).join('\n');
      break;
    case 'executive':
      summary = selectKeyPoints(sentences, 8).join(' ');
      break;
    default:
      summary = selectKeyPoints(sentences, 5).map(s => `• ${s}`).join('\n');
  }

  summaryCache.set(cacheKey, summary);
  await updateStats();

  return { summary, method: 'extractive' };
}

// ─── Key Point Selection (TextRank-inspired) ───
function selectKeyPoints(sentences, count) {
  // Score sentences by position, length, keyword density
  const scored = sentences.map((s, i) => {
    let score = 0;

    // Position score (first and last paragraphs weighted)
    if (i < 3) score += (3 - i) * 2;
    if (i >= sentences.length - 3) score += 1;

    // Length score (prefer medium-length sentences)
    const words = s.split(/\s+/).length;
    if (words >= 10 && words <= 40) score += 2;

    // Keyword density (capitalized words, numbers)
    const caps = (s.match(/[A-Z][a-z]{2,}/g) || []).length;
    score += Math.min(caps, 3);

    // Numbers/data score
    if (/\d+/.test(s)) score += 1;

    return { sentence: s, score, index: i };
  });

  // Sort by score, pick top N, return in original order
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .sort((a, b) => a.index - b.index)
    .map(item => item.sentence);
}

// ─── Stats Management ───
async function updateStats() {
  const { stats } = await chrome.storage.local.get('stats');
  if (!stats) return;

  stats.total_summaries++;
  stats.last_active = Date.now();

  // Weekly reset
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  if (Date.now() - stats.weekly_start > weekMs) {
    stats.weekly_count = 1;
    stats.weekly_start = Date.now();
  } else {
    stats.weekly_count++;
  }

  await chrome.storage.local.set({ stats });

  // Update badge
  chrome.action.setBadgeText({ text: String(stats.total_summaries) });
  chrome.action.setBadgeBackgroundColor({ color: '#0891b2' });
}

// ─── History Management ───
async function saveToHistory(entry) {
  const { history = [] } = await chrome.storage.local.get('history');

  history.unshift({
    ...entry,
    timestamp: Date.now(),
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  });

  // Keep last 100
  if (history.length > 100) history.length = 100;

  await chrome.storage.local.set({ history });
  return { success: true };
}

// ─── Cleanup expired cache every 30 minutes ───
chrome.alarms.create('cache-cleanup', { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'cache-cleanup') {
    summaryCache.clear();
  }
});

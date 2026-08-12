// SummarAI — Side Panel Logic

(function() {
  'use strict';

  // ─── State ───
  let currentMode = 'keypoints';
  let currentTabId = null;
  let pageData = null;
  let summaries = {};
  let isLoading = false;

  // ─── DOM References ───
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const els = {
    pageTitle: $('#pageTitle'),
    pageFavicon: $('#pageFavicon'),
    pageStats: $('#pageStats'),
    methodBadge: $('#methodBadge'),
    summarizeSection: $('#summarizeSection'),
    summarizeBtn: $('#summarizeBtn'),
    loadingSection: $('#loadingSection'),
    loadingText: $('#loadingText'),
    summarySection: $('#summarySection'),
    summaryContent: $('#summaryContent'),
    summaryMeta: $('#summaryMeta'),
    errorSection: $('#errorSection'),
    errorMessage: $('#errorMessage'),
    unsupportedSection: $('#unsupportedSection'),
    actionBar: $('#actionBar'),
    historyPanel: $('#historyPanel'),
    historyList: $('#historyList'),
    settingsPanel: $('#settingsPanel'),
    statsDisplay: $('#statsDisplay'),
    reviewBanner: $('#reviewBanner'),
    adContainer: $('#adContainer'),
    modeSwitcher: $('#modeSwitcher')
  };

  // ─── Initialize ───
  async function init() {
    setupEventListeners();
    await loadSettings();
    await getCurrentTab();
    await checkEngagement();
    await checkAds();
  }

  // ─── Event Listeners ───
  function setupEventListeners() {
    // Summarize button
    els.summarizeBtn.addEventListener('click', () => summarize());

    // Mode switcher
    $$('.mode-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        setMode(pill.dataset.mode);
      });
    });

    // Action buttons
    $('#copyBtn').addEventListener('click', copySummary);
    $('#exportBtn').addEventListener('click', exportSummary);
    $('#newSummaryBtn').addEventListener('click', () => summarize(true));
    $('#retryBtn').addEventListener('click', () => summarize(true));

    // History
    $('#historyBtn').addEventListener('click', showHistory);
    $('#historyBackBtn').addEventListener('click', hideHistory);
    $('#clearHistoryBtn').addEventListener('click', clearHistory);

    // Settings
    $('#settingsBtn').addEventListener('click', showSettings);
    $('#settingsBackBtn').addEventListener('click', hideSettings);
    $('#defaultMode').addEventListener('change', saveSettings);
    $('#themeSelect').addEventListener('change', applyTheme);

    // Review
    $('#reviewDismiss').addEventListener('click', dismissReview);

    // Listen for summarize trigger from background
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === 'START_SUMMARIZE') {
        summarize();
      }
    });
  }

  // ─── Get Current Tab ───
  async function getCurrentTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      currentTabId = tab.id;
      els.pageTitle.textContent = tab.title || 'Untitled Page';
      if (tab.favIconUrl) {
        els.pageFavicon.src = tab.favIconUrl;
        els.pageFavicon.style.display = 'block';
      }
    }
  }

  // ─── Set Summary Mode ───
  function setMode(mode) {
    currentMode = mode;
    $$('.mode-pill').forEach(p => p.classList.remove('active'));
    $(`.mode-pill[data-mode="${mode}"]`).classList.add('active');

    // If we already have this summary cached, show it
    if (summaries[mode]) {
      showSummary(summaries[mode].summary, summaries[mode].method);
    }
  }

  // ─── Summarize ───
  async function summarize(force = false) {
    if (isLoading) return;

    // Check if we have a cached summary for this mode
    if (!force && summaries[currentMode]) {
      showSummary(summaries[currentMode].summary, summaries[currentMode].method);
      return;
    }

    isLoading = true;
    showLoading();

    try {
      // Step 1: Extract content
      els.loadingText.textContent = `Analyzing ${pageData?.domain || 'page'}...`;

      const extracted = await chrome.runtime.sendMessage({
        type: 'EXTRACT_CONTENT',
        tabId: currentTabId
      });

      if (extracted.error) {
        showError(extracted.error);
        return;
      }

      pageData = extracted;
      els.pageTitle.textContent = extracted.title;
      els.pageStats.textContent = `${extracted.wordCount.toLocaleString()} words · ~${Math.ceil(extracted.wordCount / 250)} min read`;

      if (extracted.favicon) {
        els.pageFavicon.src = extracted.favicon;
        els.pageFavicon.style.display = 'block';
      }

      // Step 2: Summarize
      els.loadingText.textContent = 'Generating summary...';

      const result = await chrome.runtime.sendMessage({
        type: 'SUMMARIZE',
        content: extracted.content,
        mode: currentMode,
        tabId: currentTabId
      });

      if (result.error) {
        showError(result.error);
        return;
      }

      // Cache result
      summaries[currentMode] = {
        summary: result.summary,
        method: result.method || (result.cached ? 'cached' : 'unknown')
      };

      showSummary(result.summary, result.method);

      // Save to history
      chrome.runtime.sendMessage({
        type: 'SAVE_HISTORY',
        entry: {
          title: extracted.title,
          url: extracted.url,
          domain: extracted.domain,
          mode: currentMode,
          summary: result.summary,
          method: result.method,
          wordCount: extracted.wordCount
        }
      });

      // Track engagement
      if (window.EngagementTracker) {
        window.EngagementTracker.trackEvent('summarize');
      }

      // Pre-generate other modes in background
      preGenerateOtherModes(extracted.content);

    } catch (e) {
      showError(`Failed to summarize: ${e.message}`);
    } finally {
      isLoading = false;
    }
  }

  // ─── Pre-generate other modes ───
  async function preGenerateOtherModes(content) {
    const modes = ['keypoints', 'executive', 'tldr'].filter(m => m !== currentMode && !summaries[m]);
    for (const mode of modes) {
      try {
        const result = await chrome.runtime.sendMessage({
          type: 'SUMMARIZE',
          content,
          mode,
          tabId: currentTabId
        });
        if (!result.error) {
          summaries[mode] = { summary: result.summary, method: result.method };
        }
      } catch (e) { /* non-critical */ }
    }
  }

  // ─── UI State Transitions ───
  function showLoading() {
    els.summarizeSection.classList.add('hidden');
    els.summarySection.classList.add('hidden');
    els.errorSection.classList.add('hidden');
    els.actionBar.classList.add('hidden');
    els.loadingSection.classList.remove('hidden');
  }

  function showSummary(summary, method) {
    els.loadingSection.classList.add('hidden');
    els.summarizeSection.classList.add('hidden');
    els.errorSection.classList.add('hidden');
    els.summarySection.classList.remove('hidden');
    els.actionBar.classList.remove('hidden');

    // Format summary
    els.summaryContent.textContent = summary;

    // Method badge
    const methodLabel = method === 'ai' ? '🤖 AI' : method === 'extractive' ? '📝 Extractive' : '📦 Cached';
    els.methodBadge.textContent = methodLabel;

    // Meta info
    const now = new Date();
    els.summaryMeta.textContent = `Summarized ${now.toLocaleTimeString()} · ${method === 'ai' ? 'On-device AI' : 'Smart extraction'} · ${currentMode}`;
  }

  function showError(message) {
    els.loadingSection.classList.add('hidden');
    els.summarizeSection.classList.add('hidden');
    els.summarySection.classList.add('hidden');
    els.actionBar.classList.add('hidden');
    els.errorSection.classList.remove('hidden');
    els.errorMessage.textContent = message;
    isLoading = false;
  }

  // ─── Actions ───
  async function copySummary() {
    const text = els.summaryContent.textContent;
    await navigator.clipboard.writeText(text);
    $('#copyBtn').innerHTML = '<span>✅</span> Copied!';
    setTimeout(() => {
      $('#copyBtn').innerHTML = '<span>📋</span> Copy';
    }, 2000);
  }

  function exportSummary() {
    const text = `# ${pageData?.title || 'Summary'}\n\n${els.summaryContent.textContent}\n\n---\n*Summarized by SummarAI on ${new Date().toLocaleDateString()} · Mode: ${currentMode}*\n*Source: ${pageData?.url || ''}*`;
    const blob = new Blob([text], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `summarai-${pageData?.domain || 'summary'}-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ─── History ───
  async function showHistory() {
    const { history = [] } = await chrome.storage.local.get('history');
    els.historyList.innerHTML = '';

    if (history.length === 0) {
      els.historyList.innerHTML = '<div class="empty-state">No summaries yet. Try summarizing a page!</div>';
    } else {
      history.forEach(item => {
        const div = document.createElement('div');
        div.className = 'history-item';
        div.innerHTML = `
          <div class="history-item-title">${escapeHtml(item.title)}</div>
          <div class="history-item-meta">${item.domain} · ${item.mode} · ${timeAgo(item.timestamp)}</div>
        `;
        div.addEventListener('click', () => {
          els.summaryContent.textContent = item.summary;
          hideHistory();
          els.summarySection.classList.remove('hidden');
          els.actionBar.classList.remove('hidden');
          els.summarizeSection.classList.add('hidden');
        });
        els.historyList.appendChild(div);
      });
    }

    els.historyPanel.classList.remove('hidden');
  }

  function hideHistory() { els.historyPanel.classList.add('hidden'); }

  async function clearHistory() {
    await chrome.storage.local.set({ history: [] });
    els.historyList.innerHTML = '<div class="empty-state">History cleared</div>';
  }

  // ─── Settings ───
  async function showSettings() {
    const { settings, stats } = await chrome.storage.local.get(['settings', 'stats']);
    if (settings) {
      $('#defaultMode').value = settings.default_mode || 'keypoints';
      $('#themeSelect').value = settings.theme || 'system';
    }
    if (stats) {
      const installDays = Math.ceil((Date.now() - stats.install_date) / (24 * 60 * 60 * 1000));
      els.statsDisplay.innerHTML = `
        📊 Total summaries: <strong>${stats.total_summaries}</strong><br>
        📅 This week: <strong>${stats.weekly_count}</strong><br>
        ⏱️ Using SummarAI for: <strong>${installDays} day${installDays !== 1 ? 's' : ''}</strong>
      `;
    }
    els.settingsPanel.classList.remove('hidden');
  }

  function hideSettings() { els.settingsPanel.classList.add('hidden'); }

  async function saveSettings() {
    const settings = {
      default_mode: $('#defaultMode').value,
      theme: $('#themeSelect').value
    };
    await chrome.storage.local.set({ settings });
  }

  async function loadSettings() {
    const { settings } = await chrome.storage.local.get('settings');
    if (settings) {
      currentMode = settings.default_mode || 'keypoints';
      setMode(currentMode);
      if (settings.theme && settings.theme !== 'system') {
        document.documentElement.dataset.theme = settings.theme;
      }
    }
  }

  function applyTheme() {
    const theme = $('#themeSelect').value;
    if (theme === 'system') {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
    saveSettings();
  }

  // ─── Engagement Check ───
  async function checkEngagement() {
    const { stats } = await chrome.storage.local.get('stats');
    if (!stats) return;

    const daysSinceInstall = (Date.now() - stats.install_date) / (24 * 60 * 60 * 1000);
    if (daysSinceInstall < 3) return; // Grace period

    if (stats.total_summaries >= 5 && !stats.review_prompted && Date.now() > stats.review_dismissed_until) {
      els.reviewBanner.classList.remove('hidden');
    }
  }

  async function dismissReview() {
    els.reviewBanner.classList.add('hidden');
    const { stats } = await chrome.storage.local.get('stats');
    if (stats) {
      stats.review_dismissed_until = Date.now() + 14 * 24 * 60 * 60 * 1000; // 14 days
      await chrome.storage.local.set({ stats });
    }
  }

  // ─── Ads Check ───
  async function checkAds() {
    const { feature_flags, stats } = await chrome.storage.local.get(['feature_flags', 'stats']);
    if (!feature_flags?.ads_enabled) return;
    if (stats && (Date.now() - stats.install_date) < 3 * 24 * 60 * 60 * 1000) return; // 3-day grace
    els.adContainer.classList.remove('hidden');
  }

  // ─── Helpers ───
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function timeAgo(ts) {
    const seconds = Math.floor((Date.now() - ts) / 1000);
    if (seconds < 60) return 'just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
  }

  // ─── Start ───
  init();
})();

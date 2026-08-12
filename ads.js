// SummarAI — Feature-Flagged Ad System
// Ads are OFF by default. Gated behind feature_flags.ads_enabled.

window.AdsManager = (function() {
  'use strict';

  const TIPS = [
    '💡 Tip: Try Custom Prompt mode for specific questions about this article',
    '💡 Tip: Use Alt+S to summarize any page instantly',
    '💡 Tip: Your summaries are saved in History — access them anytime',
    '💡 Tip: Switch between Key Points, Executive, and TLDR modes',
    '💡 Tip: Export summaries as Markdown for your notes',
    '💡 Tip: All processing happens on your device — nothing leaves your browser'
  ];

  let tipIndex = 0;

  async function init() {
    const { feature_flags, stats } = await chrome.storage.local.get(['feature_flags', 'stats']);

    if (!feature_flags?.ads_enabled) {
      showTip(); // During grace period or when ads disabled, show tips instead
      return;
    }

    // Check grace period (3 days)
    if (stats && (Date.now() - stats.install_date) < 3 * 24 * 60 * 60 * 1000) {
      showTip();
      return;
    }

    // Load and display ad
    await loadAd(feature_flags);
  }

  async function loadAd(flags) {
    const container = document.getElementById('adContainer');
    const content = document.getElementById('adContent');
    if (!container || !content) return;

    try {
      if (flags.ad_provider === 'custom') {
        // Custom ads from a JSON endpoint
        await loadCustomAd(content);
      } else {
        // For other providers, show native card
        showNativeAdCard(content);
      }
      container.classList.remove('hidden');
    } catch (e) {
      // Fail silently — show tip instead
      showTip();
    }
  }

  async function loadCustomAd(container) {
    // Custom ad cards rendered from fetched JSON
    // CSP-compliant: no third-party scripts, just data
    container.innerHTML = `
      <div class="native-ad-card">
        <div class="ad-title">Upgrade to SummarAI Pro</div>
        <div class="ad-desc">Unlimited history, custom prompts, no ads — $2/mo or $10 one-time</div>
      </div>
    `;
  }

  function showNativeAdCard(container) {
    container.innerHTML = `
      <div class="native-ad-card">
        <div class="ad-title">SummarAI Pro</div>
        <div class="ad-desc">Remove ads and unlock all features</div>
      </div>
    `;
  }

  function showTip() {
    const tipEl = document.getElementById('tipContent');
    if (!tipEl) return;

    tipEl.textContent = TIPS[tipIndex % TIPS.length];
    tipIndex++;

    const container = document.getElementById('adContainer');
    if (container) container.classList.remove('hidden');
  }

  return { init };
})();

// Auto-initialize
document.addEventListener('DOMContentLoaded', () => {
  if (window.AdsManager) window.AdsManager.init();
});

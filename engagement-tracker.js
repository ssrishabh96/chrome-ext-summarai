// SummarAI — Engagement Tracker
// Tracks usage events and manages review prompt timing

window.EngagementTracker = (function() {
  'use strict';

  const EVENTS_KEY = 'engagement_events';
  const REVIEW_THRESHOLD = 5;

  async function trackEvent(eventName, data = {}) {
    const { engagement_events = [] } = await chrome.storage.local.get(EVENTS_KEY);
    engagement_events.push({
      event: eventName,
      timestamp: Date.now(),
      ...data
    });

    // Keep last 500 events
    if (engagement_events.length > 500) {
      engagement_events.splice(0, engagement_events.length - 500);
    }

    await chrome.storage.local.set({ [EVENTS_KEY]: engagement_events });

    // Check if should show review prompt
    const coreEvents = engagement_events.filter(e => e.event === 'summarize');
    if (coreEvents.length >= REVIEW_THRESHOLD) {
      checkReviewEligibility();
    }
  }

  async function checkReviewEligibility() {
    const { stats } = await chrome.storage.local.get('stats');
    if (!stats) return;

    const daysSinceInstall = (Date.now() - stats.install_date) / (24 * 60 * 60 * 1000);
    if (daysSinceInstall < 3) return;

    if (stats.review_prompted || Date.now() < stats.review_dismissed_until) return;

    const banner = document.getElementById('reviewBanner');
    if (banner) banner.classList.remove('hidden');
  }

  async function getUsageStats() {
    const { engagement_events = [] } = await chrome.storage.local.get(EVENTS_KEY);
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const weekMs = 7 * dayMs;

    return {
      total: engagement_events.length,
      today: engagement_events.filter(e => now - e.timestamp < dayMs).length,
      thisWeek: engagement_events.filter(e => now - e.timestamp < weekMs).length,
      byType: engagement_events.reduce((acc, e) => {
        acc[e.event] = (acc[e.event] || 0) + 1;
        return acc;
      }, {})
    };
  }

  async function getFeatureHeatmap() {
    const { engagement_events = [] } = await chrome.storage.local.get(EVENTS_KEY);
    return engagement_events.reduce((acc, e) => {
      acc[e.event] = (acc[e.event] || 0) + 1;
      return acc;
    }, {});
  }

  return { trackEvent, getUsageStats, getFeatureHeatmap, checkReviewEligibility };
})();

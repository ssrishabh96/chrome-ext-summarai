// SummarAI — Content Script
// Handles content extraction messaging and inline notifications

(function() {
  'use strict';

  // ─── Toast Notification ───
  function showToast(message, duration = 2000) {
    const existing = document.getElementById('summarai-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'summarai-toast';
    toast.textContent = message;
    Object.assign(toast.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      background: '#0891b2',
      color: 'white',
      padding: '12px 20px',
      borderRadius: '8px',
      fontSize: '14px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      zIndex: '999999',
      boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
      transition: 'opacity 0.3s, transform 0.3s',
      opacity: '0',
      transform: 'translateY(10px)'
    });

    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // ─── Listen for messages from background ───
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'SHOW_TOAST') {
      showToast(msg.message, msg.duration);
      sendResponse({ ok: true });
    }
    if (msg.type === 'EXTRACT_INLINE') {
      // Direct extraction from content script context
      const result = extractContent();
      sendResponse(result);
    }
    return false;
  });

  function extractContent() {
    try {
      const article = document.querySelector('article') ||
                      document.querySelector('[role="main"]') ||
                      document.querySelector('main') ||
                      document.querySelector('.post-content, .article-content, .entry-content');

      let content = '';
      if (article) {
        content = article.innerText;
      } else {
        const clone = document.body.cloneNode(true);
        ['nav', 'footer', 'aside', 'header', 'script', 'style', 'noscript'].forEach(sel => {
          clone.querySelectorAll(sel).forEach(el => el.remove());
        });
        content = clone.innerText;
      }

      content = content.replace(/\n{3,}/g, '\n\n').trim();
      const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;

      return {
        title: document.title,
        content,
        wordCount,
        url: window.location.href,
        favicon: document.querySelector('link[rel*="icon"]')?.href || '',
        domain: window.location.hostname
      };
    } catch (e) {
      return { error: e.message };
    }
  }
})();

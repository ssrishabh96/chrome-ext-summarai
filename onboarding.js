// SummarAI — Onboarding Logic

let currentStep = 1;

function nextStep(step) {
  document.querySelectorAll('.step').forEach(s => s.classList.remove('active'));
  document.getElementById(`step${step}`).classList.add('active');

  document.querySelectorAll('.dot').forEach(d => d.classList.remove('active'));
  document.querySelector(`.dot[data-step="${step}"]`).classList.add('active');

  currentStep = step;

  if (step === 2) checkAIStatus();
}

async function checkAIStatus() {
  const statusEl = document.getElementById('aiStatus');
  try {
    if (typeof self.ai !== 'undefined' && self.ai.summarizer) {
      const caps = await self.ai.summarizer.capabilities();
      if (caps.available === 'no') {
        statusEl.innerHTML = `
          <div class="status-fallback">
            <span class="status-icon">📝</span>
            <div>
              <strong>On-device AI not available on this device</strong>
              <p>No worries! SummarAI uses smart extractive summarization as a fallback. Your summaries are still private and processed locally.</p>
            </div>
          </div>
        `;
      } else {
        statusEl.innerHTML = `
          <div class="status-ready">
            <span class="status-icon">🤖</span>
            <div>
              <strong>On-device AI ready!</strong>
              <p>Your device supports Chrome's built-in AI. Summaries will be generated using Gemini Nano — fast, smart, and fully private.</p>
            </div>
          </div>
        `;
      }
    } else {
      statusEl.innerHTML = `
        <div class="status-fallback">
          <span class="status-icon">📝</span>
          <div>
            <strong>Using smart extractive summarization</strong>
            <p>Chrome's built-in AI isn't available yet, but SummarAI works great with intelligent text extraction. All processing stays local.</p>
          </div>
        </div>
      `;
    }
  } catch (e) {
    statusEl.innerHTML = `
      <div class="status-fallback">
        <span class="status-icon">📝</span>
        <div>
          <strong>Using smart extractive summarization</strong>
          <p>SummarAI will use intelligent text extraction. All processing stays on your device.</p>
        </div>
      </div>
    `;
  }
}

async function finishOnboarding() {
  await chrome.storage.local.set({ onboarding_complete: true });
  window.close();
}

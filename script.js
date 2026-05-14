/**
 * NutriScan AI — script.js
 * ─────────────────────────────────────────────────────────
 * Flow: File upload → Base64 encode → Anthropic Vision API
 *       → Parse JSON → Render results + donut chart + history
 *
 * ⚠️  API KEY WARNING:
 * For a university project this is acceptable. NEVER push this
 * file to a public GitHub repo with a real API key in it.
 * ─────────────────────────────────────────────────────────
 */

// ──────────────────────────────────────────────
// CONFIG — replace with your real Anthropic key
// ──────────────────────────────────────────────
const API_KEY   = 'AIzaSyDPnJ4lzyHvrINmavafxQ8zTIi4cmH8vrg';
const API_URL   = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';
const MODEL     = 'Gemini-API-Key';



// System prompt: clinical nutritionist persona
const SYSTEM_PROMPT = `You are a certified senior clinical nutritionist with 20 years of experience.
Analyze the food in the image and respond ONLY with a valid JSON object.
No markdown, no backticks, no preamble — pure JSON only.

Required JSON structure:
{
  "foodName": "Short descriptive meal name (max 5 words)",
  "calories": 450,
  "protein": 32,
  "carbs": 48,
  "fats": 14,
  "sodium": 620,
  "sugar": 8,
  "fiber": 5,
  "glycemicIndex": "Medium",
  "mealType": "High-protein balanced lunch",
  "rating": "Balanced",
  "proteinNote": "Excellent for muscle recovery",
  "carbsNote": "Complex carbs for sustained energy",
  "fatsNote": "Mostly healthy unsaturated fats",
  "insight": "Two to three sentences of professional clinical dietary advice about this specific meal, written as if advising a patient. Mention specific ingredients if possible.",
  "tags": [
    {"label": "High Protein", "type": "g"},
    {"label": "Low Sugar", "type": "g"},
    {"label": "Watch Sodium", "type": "a"}
  ]
}
Tag types: "g" = positive/good, "a" = caution/moderate, "r" = warning/avoid.
Provide 2-5 tags. All numeric fields must be integers. glycemicIndex should be "Low", "Medium", or "High".`;

// Daily reference values (% calculation base)
const DAILY_VALUES = {
  calories: 2000,
  protein: 50,
  carbs: 275,
  fats: 78,
  sodium: 2300,
  sugar: 50,
  fiber: 28
};

// Colour palette for donut chart segments
const MACRO_COLORS = {
  protein: '#4caf88',
  carbs:   '#f4a742',
  fats:    '#e8785a'
};

// ──────────────────────────────────────────────
// State
// ──────────────────────────────────────────────
let currentFile    = null;  // File object
let currentB64     = null;  // Base64 string (no data: prefix)
let currentMimeType = null; // e.g. "image/jpeg"
let loadingTimer   = null;  // Interval for loading step animation

// ──────────────────────────────────────────────
// DOM references
// ──────────────────────────────────────────────
const uploadZone   = document.getElementById('uploadZone');
const fileInput    = document.getElementById('fileInput');
const previewWrap  = document.getElementById('previewWrap');
const previewImg   = document.getElementById('previewImg');
const previewName  = document.getElementById('previewName');
const loadingPanel = document.getElementById('loadingPanel');
const errorBox     = document.getElementById('errorBox');
const resultsPanel = document.getElementById('resultsPanel');
const btnAnalyze   = document.getElementById('btnAnalyze');
const btnReupload  = document.getElementById('btnReupload');
const btnNew       = document.getElementById('btnNew');
const btnClear     = document.getElementById('btnClear');
const historyList  = document.getElementById('historyList');

// ──────────────────────────────────────────────
// Utility: convert File → Base64 string
// ──────────────────────────────────────────────
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

// ──────────────────────────────────────────────
// Utility: show one section, hide others
// ──────────────────────────────────────────────
function showSection(name) {
  uploadZone.style.display   = name === 'upload'   ? '' : 'none';
  previewWrap.classList.toggle('show',   name === 'preview');
  loadingPanel.classList.toggle('show',  name === 'loading');
  resultsPanel.classList.toggle('show',  name === 'results');
  errorBox.classList.toggle('show', false);
}

// ──────────────────────────────────────────────
// Handle file selection (drag-drop or click)
// ──────────────────────────────────────────────
async function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showError('Please upload a valid image file (JPG, PNG, or WEBP).');
    return;
  }
  currentFile     = file;
  currentMimeType = file.type;

  // Preview the image immediately
  const objectURL = URL.createObjectURL(file);
  previewImg.src  = objectURL;
  previewName.textContent = file.name;

  // Encode in background
  try {
    currentB64 = await fileToBase64(file);
  } catch {
    showError('Could not read the image file. Please try again.');
    return;
  }

  showSection('preview');
}

// File input change
fileInput.addEventListener('change', (e) => {
  if (e.target.files[0]) handleFile(e.target.files[0]);
});

// Drag-and-drop
uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('drag');
});
uploadZone.addEventListener('dragleave', () => {
  uploadZone.classList.remove('drag');
});
uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('drag');
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});

// ──────────────────────────────────────────────
// Reset to upload state
// ──────────────────────────────────────────────
function resetToUpload() {
  currentFile = currentB64 = currentMimeType = null;
  fileInput.value = '';
  showSection('upload');
  uploadZone.style.display = '';
}

btnReupload.addEventListener('click', resetToUpload);
btnNew.addEventListener('click', resetToUpload);

// ──────────────────────────────────────────────
// Loading step animation
// ──────────────────────────────────────────────
function startLoadingAnimation() {
  const steps = ['ls1', 'ls2', 'ls3', 'ls4'];
  let idx = 0;

  // Reset all
  steps.forEach(id => document.getElementById(id).classList.remove('active'));
  document.getElementById(steps[0]).classList.add('active');

  loadingTimer = setInterval(() => {
    document.getElementById(steps[idx]).classList.remove('active');
    idx = (idx + 1) % steps.length;
    document.getElementById(steps[idx]).classList.add('active');
  }, 1400);
}

function stopLoadingAnimation() {
  clearInterval(loadingTimer);
}

// ──────────────────────────────────────────────
// Error display
// ──────────────────────────────────────────────
function showError(msg) {
  errorBox.textContent = '⚠ ' + msg;
  errorBox.classList.add('show');
}

// ──────────────────────────────────────────────
// Analyze button click → API call
// ──────────────────────────────────────────────

btnAnalyze.addEventListener('click', async () => {
  if (!currentB64) {
    showError('No image loaded. Please upload a food photo first.');
    return;
  }

  showSection('loading');
  startLoadingAnimation();

  try {
    const response = await fetch(`${API_URL}?key=${API_KEY}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: SYSTEM_PROMPT + "\nAnalyze this food image and return the JSON."
              },
              {
                inline_data: {
                  mime_type: currentMimeType,
                  data: currentB64
                }
              }
            ]
          }
        ]
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error("API Error: " + errText);
    }

    const data = await response.json();

    // Extract Gemini response text
    const rawText =
      data.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!rawText) {
      throw new Error("Empty response from AI");
    }

    // Clean + parse JSON
    let parsed;
    try {
      const cleaned = rawText.replace(/```json|```/gi, '').trim();
      parsed = JSON.parse(cleaned);
    } catch (e) {
      console.log("RAW RESPONSE:", rawText);
      throw new Error('AI returned invalid JSON format');
    }

    stopLoadingAnimation();
    renderResults(parsed);

    saveToHistory(parsed);
    renderHistory();

    showSection('results');

  } catch (err) {
    stopLoadingAnimation();
    showSection('preview');
    showError(err.message || 'Analysis failed.');
  }
});

// ──────────────────────────────────────────────
// Render results into the DOM
// ──────────────────────────────────────────────
function renderResults(d) {
  // Header
  document.getElementById('rFoodName').textContent  = d.foodName  || 'Analyzed Meal';
  document.getElementById('ratingBadge').textContent = d.rating   || 'Analyzed';

  // Calorie hero
  document.getElementById('rCalories').textContent  = d.calories  || '—';
  document.getElementById('rMealType').textContent  = d.mealType  || '';

  // Macros
  document.getElementById('rProtein').textContent   = d.protein   || 0;
  document.getElementById('rCarbs').textContent     = d.carbs     || 0;
  document.getElementById('rFats').textContent      = d.fats      || 0;
  document.getElementById('rProteinNote').textContent = d.proteinNote || '';
  document.getElementById('rCarbsNote').textContent   = d.carbsNote   || '';
  document.getElementById('rFatsNote').textContent    = d.fatsNote    || '';

  // Micronutrients
  document.getElementById('rSodium').textContent    = d.sodium    || '—';
  document.getElementById('rSugar').textContent     = d.sugar     || '—';
  document.getElementById('rFiber').textContent     = d.fiber     || '—';
  document.getElementById('rGI').textContent        = d.glycemicIndex || '—';

  // Insight text
  document.getElementById('rInsight').textContent   = d.insight   || '';

  // Tags
  const tagsEl = document.getElementById('rTags');
  tagsEl.innerHTML = (d.tags || [])
    .map(t => `<span class="tag tag-${t.type}">${t.label}</span>`)
    .join('');

  // Animate macro bars (short delay for visual effect)
  const total = (d.protein || 0) + (d.carbs || 0) + (d.fats || 0);
  if (total > 0) {
    setTimeout(() => {
      document.getElementById('barP').style.width = Math.round((d.protein / total) * 100) + '%';
      document.getElementById('barC').style.width = Math.round((d.carbs / total) * 100) + '%';
      document.getElementById('barF').style.width = Math.round((d.fats / total) * 100) + '%';
    }, 200);
  }

  // Donut chart
  drawDonutChart(d.protein || 0, d.carbs || 0, d.fats || 0);

  // Daily values bars
  renderDailyBars(d);
}

// ──────────────────────────────────────────────
// Canvas donut chart (pure JS, no library)
// ──────────────────────────────────────────────
function drawDonutChart(protein, carbs, fats) {
  const canvas = document.getElementById('donutChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H / 2;
  const outerR = 52, innerR = 32;

  ctx.clearRect(0, 0, W, H);

  const values = [
    { val: protein, color: MACRO_COLORS.protein },
    { val: carbs,   color: MACRO_COLORS.carbs },
    { val: fats,    color: MACRO_COLORS.fats }
  ];
  const total = values.reduce((s, v) => s + v.val, 0);
  if (total === 0) return;

  let startAngle = -Math.PI / 2; // start at 12 o'clock
  const gap = 0.03; // radians gap between segments

  values.forEach(({ val, color }) => {
    const slice = (val / total) * (2 * Math.PI) - gap;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerR, startAngle + gap / 2, startAngle + slice + gap / 2);
    ctx.arc(cx, cy, innerR, startAngle + slice + gap / 2, startAngle + gap / 2, true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    startAngle += (val / total) * (2 * Math.PI);
  });
}

// ──────────────────────────────────────────────
// Daily recommended value bars
// ──────────────────────────────────────────────
function renderDailyBars(d) {
  const container = document.getElementById('dailyBars');
  if (!container) return;

  const items = [
    { label: 'Calories',    val: d.calories || 0, dv: DAILY_VALUES.calories, color: '#4a9b6f' },
    { label: 'Protein',     val: d.protein  || 0, dv: DAILY_VALUES.protein,  color: MACRO_COLORS.protein },
    { label: 'Carbs',       val: d.carbs    || 0, dv: DAILY_VALUES.carbs,    color: MACRO_COLORS.carbs },
    { label: 'Fats',        val: d.fats     || 0, dv: DAILY_VALUES.fats,     color: MACRO_COLORS.fats },
    { label: 'Sodium',      val: d.sodium   || 0, dv: DAILY_VALUES.sodium,   color: '#9b8b4a' },
    { label: 'Fiber',       val: d.fiber    || 0, dv: DAILY_VALUES.fiber,    color: '#6a9b4a' }
  ];

  container.innerHTML = items.map(item => {
    const pct = Math.min(Math.round((item.val / item.dv) * 100), 100);
    return `
      <div class="daily-row">
        <span class="daily-name">${item.label}</span>
        <div class="daily-track">
          <div class="daily-fill" style="width:0%; background:${item.color};"
               data-target="${pct}"></div>
        </div>
        <span class="daily-pct">${pct}%</span>
      </div>`;
  }).join('');

  // Animate bars
  setTimeout(() => {
    container.querySelectorAll('.daily-fill').forEach(el => {
      el.style.width = el.dataset.target + '%';
    });
  }, 300);
}

// ──────────────────────────────────────────────
// Local Storage — History
// ──────────────────────────────────────────────
const STORAGE_KEY = 'nutriscan_history';

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveToHistory(data) {
  const history = loadHistory();
  const entry = {
    id:       Date.now(),
    foodName: data.foodName || 'Meal',
    calories: data.calories || 0,
    protein:  data.protein  || 0,
    carbs:    data.carbs    || 0,
    fats:     data.fats     || 0,
    rating:   data.rating   || '',
    date:     new Date().toLocaleString('en-US', {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }),
    // Store a small data URL thumb (resized for storage)
    thumb: getThumbnailDataUrl()
  };

  history.unshift(entry);
  // Keep last 10 entries only
  localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, 10)));
}

// Create a compact thumbnail from the current preview image
function getThumbnailDataUrl() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width  = 80;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(previewImg, 0, 0, 80, 80);
    return canvas.toDataURL('image/jpeg', 0.5);
  } catch {
    return null;
  }
}

function renderHistory() {
  const history = loadHistory();

  if (!history.length) {
    historyList.innerHTML = `
      <div class="no-history">
        🥗 No analysis history yet.<br/>Upload a meal photo above to get started.
      </div>`;
    return;
  }

  historyList.innerHTML = history.map(item => `
    <div class="history-item">
      <div class="hi-left">
        ${item.thumb
          ? `<img class="hi-thumb" src="${item.thumb}" alt="${item.foodName}" />`
          : `<div class="hi-thumb-placeholder">🍽</div>`
        }
        <div>
          <div class="hi-name">${item.foodName}</div>
          <div class="hi-date">${item.date}</div>
        </div>
      </div>
      <div class="hi-right">
        <div class="hi-cal">${item.calories} kcal</div>
        <div class="hi-macros">P ${item.protein}g · C ${item.carbs}g · F ${item.fats}g</div>
      </div>
    </div>`).join('');
}

// Clear history
btnClear.addEventListener('click', () => {
  if (confirm('Clear all analysis history? This cannot be undone.')) {
    localStorage.removeItem(STORAGE_KEY);
    renderHistory();
  }
});

// ──────────────────────────────────────────────
// Smooth scroll for header nav
// ──────────────────────────────────────────────
document.querySelectorAll('a[href^="#"]').forEach(link => {
  link.addEventListener('click', (e) => {
    const target = document.querySelector(link.getAttribute('href'));
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
});

// ──────────────────────────────────────────────
// Init
// ──────────────────────────────────────────────
renderHistory();

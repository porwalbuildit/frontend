// Blynk configuration
const BLYNK_AUTH_TOKEN = "KKCq01PL4EudAs4WVFvAjLPQYH7F62zy";

// DOM elements
const tdsValueElement = document.getElementById('tds-value');
const ecValueElement = document.getElementById('ec-value');
const tdsQualityElement = document.getElementById('tds-quality');
const tdsSuitabilityElement = document.getElementById('tds-suitability');
const tdsHealthElement = document.getElementById('tds-health');
const tdsProgressElement = document.getElementById('tds-progress');
const updateTimeElement = document.getElementById('update-time');
const hardnessValueElement = document.getElementById('hardness-value');
const salinityValueElement = document.getElementById('salinity-value');
const suggestionsListElement = document.getElementById('smart-suggestions');
const historyChartCanvas = document.getElementById('history-chart');
const tdsStatusElement = document.getElementById('tds-status');
const ecStatusElement = document.getElementById('ec-status');
const soilRiskPill = document.getElementById('soil-risk-pill');
const lrValueElement = document.getElementById('lr-value');
const ecThresholdElement = document.getElementById('ec-threshold');
const ecThresholdInput = document.getElementById('ec-threshold-input');
const themeToggleButton = document.getElementById('theme-toggle');
const downloadButton = document.getElementById('download-btn');
const downloadToast = document.getElementById('download-toast');

// Blynk API endpoints for virtual pins V0 (TDS) and V1 (EC)
const TDS_API_URL = `https://blynk.cloud/external/api/get?token=${BLYNK_AUTH_TOKEN}&V0`;
const EC_API_URL = `https://blynk.cloud/external/api/get?token=${BLYNK_AUTH_TOKEN}&V1`;

// History data storage
const maxPoints = 60; // ~5 minutes at 5s interval
const history = {
    labels: [],
    tds: [],
    ec: [],
    timestamps: []
};

let historyChart = null;

function calculateHardnessFromTds(tdsPpm) {
    if (Number.isNaN(tdsPpm)) return null;
    return 0.7 * tdsPpm; // mg/L as CaCO3
}

function calculateSalinityFromEc(ecMilliSiemensPerCm) {
    if (Number.isNaN(ecMilliSiemensPerCm)) return null;
    return 0.55 * ecMilliSiemensPerCm; // ppt
}

function buildSuggestions(tds, ec, hardness, salinity) {
    const tips = [];
    if (!Number.isFinite(tds) || !Number.isFinite(ec)) {
        tips.push('No live data. Check sensor power and internet.');
        return tips;
    }
    // TDS-based suggestions
    if (tds <= 150) {
        tips.push('Excellent for drinking. Maintain source protection.');
    } else if (tds <= 250) {
        tips.push('Good for drinking. Monitor monthly.');
    } else if (tds <= 300) {
        tips.push('Fair: Consider carbon filtration to improve taste.');
    } else if (tds <= 500) {
        tips.push('High TDS: Use RO filtration for drinking water.');
    } else {
        tips.push('Unacceptable for drinking: Treat with RO + remineralization.');
    }

    // Hardness guidance
    if (hardness != null) {
        if (hardness < 60) tips.push('Soft water: may need remineralization for taste.');
        else if (hardness <= 120) tips.push('Moderately hard: acceptable for most uses.');
        else if (hardness <= 180) tips.push('Hard water: expect scaling; consider water softener.');
        else tips.push('Very hard water: strong scaling; use softener or anti-scale.');
    }

    // EC/Salinity for irrigation/aquarium
    if (salinity != null) {
        if (salinity < 0.5) tips.push('Low salinity: safe for most crops and freshwater fish.');
        else if (salinity <= 1.0) tips.push('Moderate salinity: monitor salt-sensitive plants.');
        else tips.push('High salinity: choose salt-tolerant crops; avoid in aquariums.');
    }
    return tips;
}

// Fetch data from Blynk
async function fetchBlynkData() {
    try {
        const [tdsResponse, ecResponse] = await Promise.all([
            fetch(TDS_API_URL),
            fetch(EC_API_URL)
        ]);
        if (!tdsResponse.ok) throw new Error('TDS data fetch failed');
        if (!ecResponse.ok) throw new Error('EC data fetch failed');
        const [tdsText, ecText] = await Promise.all([
            tdsResponse.text(),
            ecResponse.text()
        ]);
        return {
            tds: parseFloat(tdsText),
            ec: parseFloat(ecText)
        };
    } catch (error) {
        console.error('Error fetching data from Blynk:', error);
        return null;
    }
}

function updateDisplay(data) {
    if (data) {
        const tds = Number(data.tds);
        const ec = Number(data.ec);
        tdsValueElement.textContent = Number.isFinite(tds) ? tds.toFixed(0) : '--';
        ecValueElement.textContent = Number.isFinite(ec) ? ec.toFixed(2) : '--';

        updateTdsQuality(tds);

        // Derived metrics
        const hardness = calculateHardnessFromTds(tds);
        const salinity = calculateSalinityFromEc(ec);
        hardnessValueElement.textContent = hardness != null ? hardness.toFixed(0) : '--';
        salinityValueElement.textContent = salinity != null ? salinity.toFixed(2) : '--';

        // Soil salinity impact
        updateSoilImpact(ec);

        // Suggestions
        const tips = buildSuggestions(tds, ec, hardness, salinity);
        suggestionsListElement.innerHTML = '';
        tips.forEach(t => {
            const li = document.createElement('li');
            li.textContent = t;
            suggestionsListElement.appendChild(li);
        });

        // Append to history and update chart
        pushHistoryPoint(tds, ec);
        renderHistoryChart();

        // Timestamp
        const now = new Date();
        updateTimeElement.textContent = now.toLocaleTimeString();

        // Connection status
        setConnectionState(true);
    } else {
        tdsValueElement.textContent = 'Error';
        ecValueElement.textContent = 'Error';
        tdsQualityElement.textContent = 'No Data';
        tdsQualityElement.className = 'quality-indicator status-unacceptable';
        tdsSuitabilityElement.textContent = 'Unable to fetch data from sensor';
        tdsHealthElement.textContent = 'Please check your connection and try again';
        hardnessValueElement.textContent = '--';
        salinityValueElement.textContent = '--';
        suggestionsListElement.innerHTML = '<li>Check sensor and internet connection.</li>';
        lrValueElement && (lrValueElement.textContent = '--');
        soilRiskPill && (soilRiskPill.textContent = 'Risk: Disconnected');
        soilRiskPill && (soilRiskPill.className = 'quality-indicator status-unacceptable');
        setConnectionState(false);
    }
}

function updateTdsQuality(tdsValue) {
    const numeric = Number(tdsValue);
    const value = Number.isFinite(numeric) ? numeric : 0;
    const progressPercentage = Math.min((value / 500) * 100, 100);
    tdsProgressElement.style.width = `${progressPercentage}%`;

    if (value <= 150) {
        tdsQualityElement.textContent = 'Excellent';
        tdsQualityElement.className = 'quality-indicator status-excellent';
        tdsProgressElement.className = 'progress-fill progress-excellent';
        tdsSuitabilityElement.textContent = 'Safe for drinking, cooking, irrigation, livestock';
        tdsHealthElement.textContent = 'Low risk. Ensure adequate mineral intake if extremely low.';
    } else if (value <= 250) {
        tdsQualityElement.textContent = 'Good';
        tdsQualityElement.className = 'quality-indicator status-good';
        tdsProgressElement.className = 'progress-fill progress-good';
        tdsSuitabilityElement.textContent = 'Ideal for drinking; suitable for cooking and irrigation';
        tdsHealthElement.textContent = 'Generally safe with balanced minerals.';
    } else if (value <= 300) {
        tdsQualityElement.textContent = 'Fair';
        tdsQualityElement.className = 'quality-indicator status-fair';
        tdsProgressElement.className = 'progress-fill progress-fair';
        tdsSuitabilityElement.textContent = 'Potable but taste may change; sensitive groups be cautious';
        tdsHealthElement.textContent = 'Monitor for kidney stress in long-term use.';
    } else if (value <= 500) {
        tdsQualityElement.textContent = 'Poor';
        tdsQualityElement.className = 'quality-indicator status-poor';
        tdsProgressElement.className = 'progress-fill progress-poor';
        tdsSuitabilityElement.textContent = 'Not recommended for drinking. OK for cleaning and some crops';
        tdsHealthElement.textContent = 'Potential gastric irritation and hypertension risk.';
    } else {
        tdsQualityElement.textContent = 'Unacceptable';
        tdsQualityElement.className = 'quality-indicator status-unacceptable';
        tdsProgressElement.className = 'progress-fill progress-unacceptable';
        tdsSuitabilityElement.textContent = 'Unsafe for drinking; consider treatment before any use';
        tdsHealthElement.textContent = 'High risk: kidney and cardiovascular stress.';
    }
}

async function updateData() {
    const data = await fetchBlynkData();
    updateDisplay(data);
}

updateData();
setInterval(updateData, 5000);

// History chart functions
function pushHistoryPoint(tds, ec) {
    const ts = new Date();
    history.labels.push(ts.toLocaleTimeString());
    history.tds.push(Number.isFinite(tds) ? tds : null);
    history.ec.push(Number.isFinite(ec) ? ec : null);
    history.timestamps.push(ts);
    if (history.labels.length > maxPoints) {
        history.labels.shift();
        history.tds.shift();
        history.ec.shift();
        history.timestamps.shift();
    }
}

function renderHistoryChart() {
    if (!historyChartCanvas) return;
    if (!historyChart) {
        historyChart = new Chart(historyChartCanvas, {
            type: 'line',
            data: {
                labels: history.labels,
                datasets: [
                    {
                        label: 'TDS (ppm)',
                        data: history.tds,
                        borderColor: '#3498db',
                        backgroundColor: 'rgba(52, 152, 219, 0.15)',
                        tension: 0.25,
                        spanGaps: true,
                        yAxisID: 'y1'
                    },
                    {
                        label: 'EC (mS/cm)',
                        data: history.ec,
                        borderColor: '#2ecc71',
                        backgroundColor: 'rgba(46, 204, 113, 0.15)',
                        tension: 0.25,
                        spanGaps: true,
                        yAxisID: 'y2'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                stacked: false,
                plugins: {
                    legend: { position: 'top' },
                    tooltip: { enabled: true }
                },
                scales: {
                    y1: {
                        type: 'linear',
                        display: true,
                        position: 'left',
                        title: { display: true, text: 'TDS (ppm)' }
                    },
                    y2: {
                        type: 'linear',
                        display: true,
                        position: 'right',
                        title: { display: true, text: 'EC (mS/cm)' },
                        grid: { drawOnChartArea: false }
                    },
                    x: {
                        ticks: { maxRotation: 0 }
                    }
                }
            }
        });
    } else {
        historyChart.data.labels = history.labels;
        historyChart.data.datasets[0].data = history.tds;
        historyChart.data.datasets[1].data = history.ec;
        historyChart.update('none');
    }
}

// Device connection handling
function setConnectionState(connected) {
    const setEl = (el, isConnected) => {
        if (!el) return;
        el.textContent = isConnected ? 'Connected' : 'Disconnected';
        el.classList.remove(isConnected ? 'disconnected' : 'connected');
        el.classList.add(isConnected ? 'connected' : 'disconnected');
    };
    setEl(tdsStatusElement, connected);
    setEl(ecStatusElement, connected);
}

// Soil salinity impact
function updateSoilImpact(ecMsPerCm) {
    if (!soilRiskPill || !lrValueElement) return;
    const ecThreshold = parseFloat(ecThresholdElement?.textContent || '2.0');
    const ec = Number(ecMsPerCm);
    if (!Number.isFinite(ec)) {
        soilRiskPill.textContent = 'Risk: Unknown';
        soilRiskPill.className = 'quality-indicator';
        lrValueElement.textContent = '--';
        return;
    }
    let riskClass = 'status-low';
    let riskText = 'Low';
    if (ec >= 0.7 && ec < 1.5) { riskClass = 'status-medium'; riskText = 'Medium'; }
    else if (ec >= 1.5 && ec < 3) { riskClass = 'status-high'; riskText = 'High'; }
    else if (ec >= 3) { riskClass = 'status-very-high'; riskText = 'Very High'; }
    soilRiskPill.textContent = `Risk: ${riskText}`;
    soilRiskPill.className = `quality-indicator ${riskClass}`;

    const lr = ecThreshold > 0 ? ec / (5 * ecThreshold) : null;
    lrValueElement.textContent = lr != null ? lr.toFixed(2) : '--';
}

// UI: Theme + threshold + animations
function applyTheme(dark) {
    const root = document.documentElement;
    if (dark) root.classList.add('dark'); else root.classList.remove('dark');
    // Update chart grid/label colors
    if (historyChart) {
        historyChart.options.scales.x.ticks.color = dark ? '#cfe4ea' : '#2c3e50';
        historyChart.options.scales.y1.ticks = { color: dark ? '#cfe4ea' : '#2c3e50' };
        historyChart.options.scales.y2.ticks = { color: dark ? '#cfe4ea' : '#2c3e50' };
        historyChart.options.plugins.legend.labels = { color: dark ? '#cfe4ea' : '#2c3e50' };
        historyChart.update('none');
    }
}

// Persisted theme
const savedTheme = localStorage.getItem('theme');
applyTheme(savedTheme === 'dark');

if (themeToggleButton) {
    themeToggleButton.addEventListener('click', () => {
        const isDark = !document.documentElement.classList.contains('dark');
        applyTheme(isDark);
        localStorage.setItem('theme', isDark ? 'dark' : 'light');
        themeToggleButton.innerHTML = isDark ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
    });
}

// Threshold input wiring
if (ecThresholdInput) {
    ecThresholdInput.addEventListener('input', () => {
        const v = parseFloat(ecThresholdInput.value);
        if (!Number.isFinite(v) || v < 0) return;
        ecThresholdElement.textContent = v.toFixed(1);
    });
}

// Download functionality
if (downloadButton) {
    downloadButton.addEventListener('click', downloadHistoryData);
}

function downloadHistoryData() {
    // Create CSV content
    let csvContent = "Timestamp,TDS (ppm),EC (mS/cm)\n";
    
    for (let i = 0; i < history.timestamps.length; i++) {
        const timestamp = history.timestamps[i].toLocaleString();
        const tds = history.tds[i] !== null ? history.tds[i] : 'N/A';
        const ec = history.ec[i] !== null ? history.ec[i] : 'N/A';
        
        csvContent += `${timestamp},${tds},${ec}\n`;
    }
    
    // Create download link
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);
    
    link.setAttribute("href", url);
    link.setAttribute("download", `water_quality_data_${date}.csv`);
    link.style.visibility = 'hidden';
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    // Show success toast
    showToast('Data downloaded successfully!');
}

function showToast(message) {
    downloadToast.textContent = message;
    downloadToast.classList.add('show');
    
    setTimeout(() => {
        downloadToast.classList.remove('show');
    }, 3000);
}

// Smooth number tweening utility
function tweenNumber(el, finalValue, decimals = 0, durationMs = 400) {
    if (!el) return;
    el.classList.remove('skeleton');
    const start = performance.now();
    const initial = parseFloat(el.textContent.replace(/[^0-9.\-]/g, '')) || 0;
    const clamp = (num, min, max) => Math.min(Math.max(num, min), max);
    function frame(t) {
        const p = clamp((t - start) / durationMs, 0, 1);
        const value = initial + (finalValue - initial) * p;
        el.textContent = value.toFixed(decimals);
        if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

// Override set text for key numbers to use tween
function setNumber(el, value, decimals) {
    if (!Number.isFinite(value)) return;
    tweenNumber(el, value, decimals);
}

// Hook into updates by monkey-patching the earlier setters
const _updateDisplayOriginal = updateDisplay;
updateDisplay = function(data) {
    if (data) {
        const tds = Number(data.tds);
        const ec = Number(data.ec);
        if (Number.isFinite(tds)) setNumber(tdsValueElement, tds, 0); else tdsValueElement.textContent = '--';
        if (Number.isFinite(ec)) setNumber(ecValueElement, ec, 2); else ecValueElement.textContent = '--';
    }
    _updateDisplayOriginal(data);
};

// Create water bubbles for background
function createWaterBubbles() {
    const bubblesContainer = document.querySelector('.water-bubbles');
    if (!bubblesContainer) return;
    
    for (let i = 0; i < 15; i++) {
        const bubble = document.createElement('div');
        bubble.className = 'water-bubble';
        
        // Random size and position
        const size = Math.random() * 60 + 20;
        bubble.style.width = `${size}px`;
        bubble.style.height = `${size}px`;
        bubble.style.left = `${Math.random() * 100}vw`;
        bubble.style.top = `${Math.random() * 100}vh`;
        bubble.style.animationDelay = `${Math.random() * 15}s`;
        
        document.body.appendChild(bubble);
    }
}

// Initialize
createWaterBubbles();


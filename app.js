import {
    signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import {
    collection, addDoc, query, where, orderBy, onSnapshot, doc, updateDoc, deleteDoc, serverTimestamp, getDocs, setDoc, getDoc
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import {
    ref, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-storage.js";

import { appState, auth, db, storage } from './js/state.js';
import {
    escapeHtml,
    withTimeout,
    getCompleteTransportCost,
    getExpectedAmount,
    getActualSettledAmount,
    getSettlementDiff,
    formatSignedCurrency,
    getDiffColorClass,
    formatDateInputLocal
} from './js/utils.js';
import { showToast } from './js/toast.js';
import { initCsvExport } from './js/export.js';
import { logAction, fetchAndRenderAuditLogs } from './js/audit.js';
import { calculateAndRenderStats, initStats } from './js/stats.js';
import { initCalendar, renderCustomCalendar } from './js/calendar.js';
import { initLocations, loadLocations } from './js/locations.js';
import {
    initEquipmentModule,
    initEquipmentUI,
    updateEquipmentSummaryUI
} from './js/equipment.js';
import { initSettings, loadSettings } from './js/settings.js';
import { updateFormSuggestions, findMatchingSavedLocation } from './js/suggestions.js';

// UI Elements
const appLoading = document.getElementById('appLoading');
const loginView = document.getElementById('loginView');
const dashboardView = document.getElementById('dashboardView');
const loginBtn = document.getElementById('loginBtn');
const largeLoginBtn = document.getElementById('largeLoginBtn');
const guestLoginBtn = document.getElementById('guestLoginBtn');
const logoutBtn = document.getElementById('logoutBtn');
const exportBtn = document.getElementById('exportBtn');
const unsettledBadgeBtn = document.getElementById('unsettledBadgeBtn');

// Theme Toggle Logic
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeIcon = document.getElementById('themeIcon');

let isDarkMode = localStorage.getItem('theme') === 'dark';

function updateTheme() {
    if (isDarkMode) {
        document.documentElement.setAttribute('data-theme', 'dark');
        themeIcon.classList.remove('bi-moon-stars');
        themeIcon.classList.add('bi-sun-fill');
        localStorage.setItem('theme', 'dark');
    } else {
        document.documentElement.removeAttribute('data-theme');
        themeIcon.classList.remove('bi-sun-fill');
        themeIcon.classList.add('bi-moon-stars');
        localStorage.setItem('theme', 'light');
    }
}

updateTheme();

themeToggleBtn.addEventListener('click', () => {
    isDarkMode = !isDarkMode;
    updateTheme();
});

// View Toggle Elements
const btnList = document.getElementById('btnList');
const btnCalendar = document.getElementById('btnCalendar');
const btnMap = document.getElementById('btnMap');
const btnAuditLog = document.getElementById('btnAuditLog');

const listControlsWrapper = document.getElementById('listControlsWrapper');
const searchInput = document.getElementById('searchInput');
const statusFilterSelect = document.getElementById('statusFilterSelect');
const recordsContainer = document.getElementById('recordsContainer');
const calendarViewWrapper = document.getElementById('calendarViewWrapper');
const auditLogViewWrapper = document.getElementById('auditLogViewWrapper');
const statsViewWrapper = document.getElementById('statsViewWrapper');
const segmentSlider = document.getElementById('segmentSlider');
const viewToggleGroup = document.getElementById('viewToggleGroup');
const fabBtn = document.getElementById('fabBtn');

function updateSegmentSlider() {
    // Assuming 3 options, 33.333% width each
    segmentSlider.style.width = '33.333%';
    if (btnList.checked) {
        segmentSlider.style.transform = 'translateX(0)';
    } else if (btnCalendar.checked) {
        segmentSlider.style.transform = 'translateX(100%)';
    } else if (btnMap.checked) {
        segmentSlider.style.transform = 'translateX(200%)';
    }
}

// Run initially
updateSegmentSlider();

// Form Elements
const form = document.getElementById('recordForm');
const recordIdInput = document.getElementById('recordId');
const modalTitle = document.getElementById('modalTitle');
const saveRecordBtn = document.getElementById('saveRecordBtn');
const saveSpinner = document.getElementById('saveSpinner');

initEquipmentModule();

const startTimeInput = document.getElementById('startTime');
const endTimeInput = document.getElementById('endTime');
const allowanceInput = document.getElementById('allowance');
const timeCalcHint = document.getElementById('timeCalcHint');

const companionsContainer = document.getElementById('companionsContainer');
const addCompanionBtn = document.getElementById('addCompanionBtn');
const transportTypeSelect = document.getElementById('transportType');
const driverSection = document.getElementById('driverSection');
const driverSelect = document.getElementById('driverSelect');
const mileageSection = document.getElementById('mileageSection');
const mileageInput = document.getElementById('mileage');
const mileageRateHint = document.getElementById('mileageRateHint');
const roundTripBtn = document.getElementById('roundTripBtn');
let isRoundTripActive = false;

// HSR / Bus Form Elements
const hsrRadio = document.getElementById('hsrRadio');
const hsrSection = document.getElementById('hsrSection');
const hsrGoPrice = document.getElementById('hsrGoPrice');
const hsrReturnPrice = document.getElementById('hsrReturnPrice');

const busRadio = document.getElementById('busRadio');
const busSection = document.getElementById('busSection');
const busGoPrice = document.getElementById('busGoPrice');
const busReturnPrice = document.getElementById('busReturnPrice');

const recordNote = document.getElementById('recordNote');
const publicTransportSection = document.getElementById('publicTransportSection');
const clearPublicTransitBtn = document.getElementById('clearPublicTransitBtn');


const receiptsContainer = document.getElementById('receiptsContainer');
const addReceiptBtn = document.getElementById('addReceiptBtn');

const totalAmountInput = document.getElementById('totalAmount');
const totalAmountDisplay = document.getElementById('totalAmountDisplay');

let dynamicReceiptCount = 0;

// --- Auth & Setup ---

const handleLogin = async () => {
    try {
        const provider = new GoogleAuthProvider();
        await signInWithPopup(auth, provider);
    } catch (error) {
        showToast('登入失敗：' + error.message, 'danger');
    }
};

const handleLogout = async () => {
    if (appState.currentUser && appState.currentUser.isGuest) {
        window.location.reload();
        return;
    }
    try {
        await signOut(auth);
    } catch (error) {
        console.error(error);
    }
};


const guestModeAlert = document.getElementById('guestModeAlert');

const startGuestMode = () => {
    if (guestModeAlert) guestModeAlert.style.display = 'block';

    appState.currentUser = { uid: 'guest_user', isGuest: true };

    if (appLoading) appLoading.style.display = 'none';
    loginView.style.display = 'none';
    dashboardView.style.display = 'block';
    loginBtn.classList.remove('d-flex');
    loginBtn.classList.add('d-none');

    logoutBtn.classList.remove('d-none');
    logoutBtn.classList.add('d-flex');

    exportBtn.style.display = 'inline-block';
    statsNavBtn.style.display = 'inline-block';
    unsettledBadgeBtn.style.display = 'inline-block';

    let mockListeners = [];
    const triggerListeners = () => {
        const raw = localStorage.getItem('guest_records');
        const records = raw ? JSON.parse(raw) : [];
        const snapshot = records.map(r => ({
            id: r.id,
            data: () => r
        }));
        mockListeners.forEach(cb => cb(snapshot));
    };

    window.firebaseData = {
        currentUser: appState.currentUser,
        db: 'mock_db', storage: 'mock_storage',
        collection: (db, path) => path,
        addDoc: async (colPath, data) => {
            const raw = localStorage.getItem('guest_records');
            const records = raw ? JSON.parse(raw) : [];
            const newDoc = { ...data, id: Date.now().toString(), createdAt: new Date().toISOString() };
            records.unshift(newDoc);
            localStorage.setItem('guest_records', JSON.stringify(records));
            triggerListeners();
            return { id: newDoc.id };
        },
        doc: (db, path, id) => id,
        updateDoc: async (docId, updateData) => {
            const raw = localStorage.getItem('guest_records');
            let records = raw ? JSON.parse(raw) : [];
            records = records.map(r => r.id === docId ? { ...r, ...updateData } : r);
            localStorage.setItem('guest_records', JSON.stringify(records));
            triggerListeners();
        },
        deleteDoc: async (docId) => {
            const raw = localStorage.getItem('guest_records');
            let records = raw ? JSON.parse(raw) : [];
            records = records.filter(r => r.id !== docId);
            localStorage.setItem('guest_records', JSON.stringify(records));
            triggerListeners();
        },
        query: () => 'mock_query', where: () => null, orderBy: () => null,
        getDocs: async (q) => {
            if (q === 'mock_audit_query') {
                const raw = localStorage.getItem('guest_audit_logs');
                const logs = raw ? JSON.parse(raw) : [];
                return {
                    forEach: (cb) => logs.forEach(r => cb({ id: r.id, data: () => r })),
                    empty: logs.length === 0,
                    size: logs.length
                };
            }
            return { forEach: () => {}, empty: true, size: 0 };
        },
        onSnapshot: (q, cb, errCb) => {
            mockListeners.push(cb);
            triggerListeners();
            return () => { mockListeners = mockListeners.filter(l => l !== cb); };
        },
        serverTimestamp: () => new Date().toISOString(),
        ref: (storage, path) => path,
        uploadBytes: async (refPath, file) => {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.readAsDataURL(file);
                reader.onload = () => {
                    localStorage.setItem('img_' + refPath, reader.result);
                    resolve();
                };
                reader.onerror = error => reject(error);
            });
        },
        getDownloadURL: async (refPath) => localStorage.getItem('img_' + refPath),
        deleteObject: async (refPath) => localStorage.removeItem('img_' + refPath)
    };

    window.dispatchEvent(new Event('authReady'));
};

loginBtn.addEventListener('click', handleLogin);
largeLoginBtn.addEventListener('click', handleLogin);
if (guestLoginBtn) guestLoginBtn.addEventListener('click', startGuestMode);
logoutBtn.addEventListener('click', handleLogout);

onAuthStateChanged(auth, (user) => {
    if (appState.currentUser && appState.currentUser.isGuest) return;

    if (appLoading) appLoading.style.display = 'none';
    if (user) {
        appState.currentUser = user;
        loginView.style.display = 'none';
        dashboardView.style.display = 'block';

        loginBtn.classList.remove('d-flex');
        loginBtn.classList.add('d-none');

        logoutBtn.classList.remove('d-none');
        logoutBtn.classList.add('d-flex');

        exportBtn.style.display = 'inline-block';
        statsNavBtn.style.display = 'inline-block';
        unsettledBadgeBtn.style.display = 'inline-block';

        window.firebaseData = {
            db, storage, collection, addDoc, query, where, orderBy, onSnapshot, doc, updateDoc, deleteDoc, serverTimestamp, ref, uploadBytes, getDownloadURL, getDocs, deleteObject, setDoc, getDoc, currentUser: appState.currentUser
        };

        window.dispatchEvent(new Event('authReady'));
    } else {
        appState.currentUser = null;
        loginView.style.display = 'block';
        dashboardView.style.display = 'none';

        loginBtn.classList.remove('d-none');
        loginBtn.classList.add('d-flex');

        logoutBtn.classList.remove('d-flex');
        logoutBtn.classList.add('d-none');

        exportBtn.style.display = 'none';
        statsNavBtn.style.display = 'none';
        unsettledBadgeBtn.style.display = 'none';
    }
});


const mapViewWrapper = document.getElementById('mapViewWrapper');

// --- View Toggle (List/Calendar/Audit) ---
const restoreMainViews = () => {
    statsViewWrapper.style.display = 'none';
    auditLogViewWrapper.style.display = 'none';
    viewToggleGroup.style.display = 'flex';
    if (fabBtn) fabBtn.style.display = 'flex';


    if (btnList.checked) {
        if (listControlsWrapper) listControlsWrapper.style.display = 'flex';
        recordsContainer.style.display = 'flex';

        calendarViewWrapper.style.display = 'none';
        auditLogViewWrapper.style.display = 'none';
        if (mapViewWrapper) mapViewWrapper.style.display = 'none';
    } else if (btnCalendar.checked) {
        if (listControlsWrapper) listControlsWrapper.style.display = 'none';
        recordsContainer.style.display = 'none';
        calendarViewWrapper.style.display = 'block';
        auditLogViewWrapper.style.display = 'none';
        if (mapViewWrapper) mapViewWrapper.style.display = 'none';
        renderCustomCalendar();
    } else if (btnMap.checked) {
        if (listControlsWrapper) listControlsWrapper.style.display = 'none';
        recordsContainer.style.display = 'none';
        calendarViewWrapper.style.display = 'none';
        auditLogViewWrapper.style.display = 'none';
        if (mapViewWrapper) mapViewWrapper.style.display = 'block';
        if (fabBtn) fabBtn.style.display = 'none'; // Hide FAB on map view
    }
};


btnAuditLog.addEventListener('click', () => {
    // Hide main views
    if (listControlsWrapper) listControlsWrapper.style.display = 'none';
    recordsContainer.style.display = 'none';
    calendarViewWrapper.style.display = 'none';
    if (mapViewWrapper) mapViewWrapper.style.display = 'none';

    // Hide the view toggle segment slider completely and fab btn
    viewToggleGroup.style.display = 'none';
    if (fabBtn) fabBtn.style.display = 'none';

    // Show audit log
    auditLogViewWrapper.style.display = 'block';

    if (typeof fetchAndRenderAuditLogs === 'function') fetchAndRenderAuditLogs();
});

btnList.addEventListener('change', () => {
    if (btnList.checked) {
        updateSegmentSlider();
        restoreMainViews();
    }
});

btnMap.addEventListener('change', () => {
    if (btnMap.checked) {
        updateSegmentSlider();
        restoreMainViews();
    }
});

btnCalendar.addEventListener('change', () => {
    if (btnCalendar.checked) {
        updateSegmentSlider();
        restoreMainViews();
    }
});

// Stats View Toggle
const statsNavBtn = document.getElementById('statsNavBtn');
const backFromStatsBtn = document.getElementById('backFromStatsBtn');

statsNavBtn.addEventListener('click', () => {
    // Hide main views
    if (listControlsWrapper) listControlsWrapper.style.display = 'none';
    recordsContainer.style.display = 'none';
    calendarViewWrapper.style.display = 'none';
    auditLogViewWrapper.style.display = 'none';
    viewToggleGroup.style.display = 'none';
    if (fabBtn) fabBtn.style.display = 'none';

    // Show stats
    statsViewWrapper.style.display = 'block';

    // Trigger render
    if (typeof calculateAndRenderStats === 'function') {
        calculateAndRenderStats();
    }
});

backFromStatsBtn.addEventListener('click', restoreMainViews);

const backFromAuditBtn = document.getElementById('backFromAuditBtn');
if (backFromAuditBtn) {
    backFromAuditBtn.addEventListener('click', restoreMainViews);
}

// --- Form Dynamic Logic ---

const btnSetDailyRate = document.getElementById('btnSetDailyRate');
const dailyRateInput = document.getElementById('dailyRateInput');
const saveDailyRateBtn = document.getElementById('saveDailyRateBtn');
let dailyRateModalInstance = null;

if (btnSetDailyRate) {
    btnSetDailyRate.addEventListener('click', () => {
        dailyRateInput.value = appState.currentDailyRate;
        const modalEl = document.getElementById('dailyRateModal');
        if (!dailyRateModalInstance) {
            dailyRateModalInstance = new bootstrap.Modal(modalEl);
        }
        dailyRateModalInstance.show();
    });
}

if (saveDailyRateBtn) {
    saveDailyRateBtn.addEventListener('click', () => {
        const val = parseInt(dailyRateInput.value, 10);
        if (!isNaN(val) && val >= 0) {
            appState.currentDailyRate = val;
            // Clear manual override since they are explicitly setting the rate
            delete allowanceInput.dataset.manualOverride;
            calculateAllowance();
            if (dailyRateModalInstance) dailyRateModalInstance.hide();
        } else {
            showToast('請輸入有效的金額', 'warning');
        }
    });
}

const calculateAllowance = (systemOnly = false) => {
    const startVal = startTimeInput.value;
    const endVal = endTimeInput.value;

    if (!startVal || !endVal) {
        if (!allowanceInput.dataset.manualOverride) {
            allowanceInput.value = 0;
            timeCalcHint.textContent = "請先輸入起訖時間計算雜費";
        }
        calculateTotal();
        return 0;
    }

    const start = new Date(startVal);
    const end = new Date(endVal);

    if (end <= start) {
        if (!allowanceInput.dataset.manualOverride) {
            allowanceInput.value = 0;
            timeCalcHint.textContent = "結束時間必須晚於開始時間";
            timeCalcHint.classList.add('text-danger');
        }
        calculateTotal();
        return 0;
    }

    timeCalcHint.classList.remove('text-danger');

    let totalAllowance = 0;
    let daysCount = 0;

    const currentDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());

    while (currentDay <= endDay) {
        daysCount++;
        const dayStart = new Date(currentDay);
        const dayEnd = new Date(currentDay);
        dayEnd.setDate(dayEnd.getDate() + 1);

        const overlapStart = start > dayStart ? start : dayStart;
        const overlapEnd = end < dayEnd ? end : dayEnd;
        const overlapMs = overlapEnd - overlapStart;

        if (overlapMs > 0) {
            const overlapHours = overlapMs / (1000 * 60 * 60);
            const defaultAllowance = appState.currentDailyRate;
            if (overlapHours >= 4) {
                totalAllowance += defaultAllowance;
            } else {
                totalAllowance += defaultAllowance / 2;
            }
        }
        currentDay.setDate(currentDay.getDate() + 1);
    }

    // Save the system estimated value for reference
    allowanceInput.dataset.systemEstimate = totalAllowance;

    if (systemOnly) return totalAllowance;

    if (!allowanceInput.dataset.manualOverride) {
        allowanceInput.value = totalAllowance;
        timeCalcHint.innerHTML = `<span class="badge bg-primary">系統試算</span> 每日 $${appState.currentDailyRate}｜共 ${daysCount} 天｜雜費小計 $${totalAllowance}`;
    } else {
         timeCalcHint.innerHTML = `<span class="badge bg-warning text-dark">手動修改</span> 已手動調整雜費（原系統估算為 ${allowanceInput.dataset.systemEstimate || 0}）`;
    }
    calculateTotal();
    return totalAllowance;
};

startTimeInput.addEventListener('change', () => {
    delete allowanceInput.dataset.manualOverride;
    calculateAllowance();
});
endTimeInput.addEventListener('change', () => {
    delete allowanceInput.dataset.manualOverride;
    calculateAllowance();
});

allowanceInput.addEventListener('input', function() {
    if (this.value !== '') {
        this.dataset.manualOverride = 'true';
        timeCalcHint.innerHTML = `<span class="badge bg-warning text-dark">手動修改</span> 已手動調整雜費（原系統估算為 ${allowanceInput.dataset.systemEstimate || 0}）`;
    } else {
        delete this.dataset.manualOverride;
        calculateAllowance();
    }
    calculateTotal();
});

const getCompanionsList = () => {
    const inputs = companionsContainer.querySelectorAll('.companion-input');
    const list = [];
    inputs.forEach(input => {
        const val = input.value.trim();
        if (val) list.push(val);
    });
    return list;
};

// Helper to create companion input wrapper
const createCompanionInput = (value = '', index) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'd-flex align-items-center mb-2 companion-wrapper';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ios-input companion-input flex-grow-1';
    input.placeholder = `人員`;
    input.setAttribute('list', 'companionSuggestions');
    input.setAttribute('autocomplete', 'off');
    if (value) input.value = value;
    input.addEventListener('input', updateDriverOptions);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-link text-danger p-0 ms-2';
    deleteBtn.innerHTML = '<i class="bi bi-trash"></i>';
    deleteBtn.addEventListener('click', () => {
        wrapper.remove();
        updateDriverOptions();
    });

    wrapper.appendChild(input);
    wrapper.appendChild(deleteBtn);
    return wrapper;
};

// Add Companion Button
addCompanionBtn.addEventListener('click', () => {
    const num = companionsContainer.querySelectorAll('.companion-input').length + 1;
    companionsContainer.appendChild(createCompanionInput('', num));
});

const updateDriverOptions = () => {
    const type = transportTypeSelect.value;

    // Reset and hide everything first
    driverSection.classList.remove('show');
    mileageSection.classList.remove('show');
    publicTransportSection.classList.remove('show');

    if (type === 'none') {
        // Clear public transport selection
        radioLastChecked = null;
        hsrRadio.checked = false;
        busRadio.checked = false;
        handlePublicTransitChange();
        clearPublicTransitBtn.style.display = 'none';

        // Clear driver/mileage
        driverSelect.value = 'self';
        mileageInput.value = '';

        return;
    } else if (type === 'public') {
        publicTransportSection.classList.add('show');

        // Clear driver/mileage
        driverSelect.value = 'self';
        mileageInput.value = '';
        return;
    } else if (type === 'car' || type === 'motorcycle') {
        // Clear public transport selection
        radioLastChecked = null;
        hsrRadio.checked = false;
        busRadio.checked = false;
        handlePublicTransitChange();
        clearPublicTransitBtn.style.display = 'none';

        driverSection.classList.add('show');
        const companions = getCompanionsList();

        // Save current selection to restore if possible
        const currentVal = driverSelect.value;
        driverSelect.innerHTML = '<option value="self">自己 (計算里程費)</option>';

        companions.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c;
            opt.textContent = `${c} (不計算里程費)`;
            driverSelect.appendChild(opt);
        });

        if (Array.from(driverSelect.options).some(o => o.value === currentVal)) {
            driverSelect.value = currentVal;
        }
        handleDriverChange();
    }
};

transportTypeSelect.addEventListener('change', updateDriverOptions);

// Make radios deselectable
let radioLastChecked = null;
const handlePublicTransitChange = () => {
    clearPublicTransitBtn.style.display = (hsrRadio.checked || busRadio.checked) ? 'inline-block' : 'none';

    if (hsrRadio.checked) {
        hsrSection.classList.add('show');
    } else {
        hsrSection.classList.remove('show');
        hsrGoPrice.value = '';
        hsrReturnPrice.value = '';
        ['hsrGoThumb', 'hsrReturnThumb'].forEach(id => {
            const el = document.getElementById(id);
            if(el) { el.innerHTML = ''; el.dataset.url = ''; el.dataset.path = ''; }
        });
        document.querySelectorAll('.hsr-go-file, .hsr-return-file').forEach(el => el.value = '');
    }

    if (busRadio.checked) {
        busSection.classList.add('show');
    } else {
        busSection.classList.remove('show');
        busGoPrice.value = '';
        busReturnPrice.value = '';
        ['busGoThumb', 'busReturnThumb'].forEach(id => {
            const el = document.getElementById(id);
            if(el) { el.innerHTML = ''; el.dataset.url = ''; el.dataset.path = ''; }
        });
        document.querySelectorAll('.bus-go-file, .bus-return-file').forEach(el => el.value = '');
    }

    calculateTotal();
};

hsrRadio.addEventListener('change', handlePublicTransitChange);
busRadio.addEventListener('change', handlePublicTransitChange);

clearPublicTransitBtn.addEventListener('click', () => {
    hsrRadio.checked = false;
    busRadio.checked = false;
    handlePublicTransitChange();
});





[hsrGoPrice, hsrReturnPrice, busGoPrice, busReturnPrice].forEach(input => {
    if (input) input.addEventListener('input', calculateTotal);
});


// Initialize default companion inputs on load
document.addEventListener('DOMContentLoaded', () => {
    // We already do this on modal open, but for initial state if modal is already open/in HTML:
    if(companionsContainer.children.length === 0) {
        for(let i=1; i<=3; i++) {
            companionsContainer.appendChild(createCompanionInput('', i));
        }
    }
});


const handleDriverChange = () => {
    const type = transportTypeSelect.value;
    if (type !== 'car' && type !== 'motorcycle') return;

    if (driverSelect.value === 'self') {
        mileageSection.classList.add('show');
        if (type === 'car') {
            mileageRateHint.textContent = "汽車：每公里補助 $3";
            mileageInput.dataset.rate = "3";
        } else {
            mileageRateHint.textContent = "機車：每公里補助 $2";
            mileageInput.dataset.rate = "2";
        }

        // Let calculateTotal handle the text updates so it's always consistent
        calculateTotal();
    } else {
        // Someone else is driving, no mileage for self
        mileageSection.classList.remove('show');
        mileageInput.value = '';
        isRoundTripActive = false;
        roundTripBtn.classList.remove('active', 'btn-secondary');
        roundTripBtn.classList.add('btn-outline-secondary');
    }
    calculateTotal();
};
driverSelect.addEventListener('change', handleDriverChange);

mileageInput.addEventListener('input', () => {
    if (isRoundTripActive) {
        isRoundTripActive = false;
        roundTripBtn.classList.remove('active', 'btn-secondary');
        roundTripBtn.classList.add('btn-outline-secondary');
    }
    calculateTotal();
});

roundTripBtn.addEventListener('click', () => {
    const currentVal = parseFloat(mileageInput.value) || 0;
    if (isRoundTripActive) {
        isRoundTripActive = false;
        roundTripBtn.classList.remove('active', 'btn-secondary');
        roundTripBtn.classList.add('btn-outline-secondary');
        mileageInput.value = currentVal / 2;
    } else {
        isRoundTripActive = true;
        roundTripBtn.classList.remove('btn-outline-secondary');
        roundTripBtn.classList.add('active', 'btn-secondary');
        mileageInput.value = currentVal * 2;
    }
    calculateTotal();
});

// Dynamic Receipts
const createReceiptEl = (data = null) => {
    const id = `receipt_${Date.now()}_${dynamicReceiptCount++}`;
    const el = document.createElement('div');
    el.className = 'receipt-item position-relative';
    el.dataset.id = id;

    // Use existing image path if provided (for edit mode)
    let imgHidden = '';
    let imgUrlHidden = '';
    let imgThumbHtml = '';
    if (data && data.path) {
        imgHidden = `<input type="hidden" class="receipt-old-path" value="${data.path}">`;
        imgUrlHidden = `<input type="hidden" class="receipt-old-url" value="${data.url}">`;
        imgThumbHtml = `<img src="${data.url}" class="receipt-thumbnail mt-2">`;
    }

    el.innerHTML = `
        <button type="button" class="delete-receipt-btn"><i class="bi bi-trash"></i></button>
        <div class="mb-2">
            <input type="text" class="ios-input receipt-name" placeholder="發票項目名稱 (例如：高鐵去程, 住宿)" value="${data ? escapeHtml(data.name) : ''}" required>
        </div>
        <div class="d-flex align-items-center mb-2">
            <span class="fw-bold text-muted me-2">$</span>
            <input type="number" class="ios-input receipt-price" placeholder="金額" min="0" value="${data ? data.price : ''}" required>
        </div>
        <div>
            <input type="file" class="ios-input receipt-file" accept="image/*" style="font-size: 0.8rem;">
            ${imgHidden}
            ${imgUrlHidden}
            ${imgThumbHtml}
        </div>
    `;

    el.querySelector('.delete-receipt-btn').addEventListener('click', () => {
        el.remove();
        calculateTotal();
    });

    el.querySelector('.receipt-price').addEventListener('input', calculateTotal);

    return el;
};

addReceiptBtn.addEventListener('click', () => {
    receiptsContainer.appendChild(createReceiptEl());
});

function getRouteFees() {
    const price = appState.userSettings.pricePerKm || 3;
    const hsrKm = appState.userSettings.hsrKm || 0;
    const busKm = appState.userSettings.busKm || 0;
    return {
        hsr: { km: hsrKm, roundTripKm: hsrKm * 2, fee: Math.round(hsrKm * 2 * price) },
        bus: { km: busKm, roundTripKm: busKm * 2, fee: Math.round(busKm * 2 * price) }
    };
}

function calculateTotal() {
    const allowance = parseFloat(allowanceInput.value) || 0;

    let transportCost = 0;
    const type = transportTypeSelect.value;
    if ((type === 'car' || type === 'motorcycle') && driverSelect.value === 'self') {
        const mileage = parseFloat(mileageInput.value) || 0;
        const rate = parseFloat(mileageInput.dataset.rate) || 0;
        const cost = (mileage * rate) || 0;
        transportCost += cost;

        // Update UI dynamically to show the user the calculated amount
        const typeStr = type === 'car' ? '汽車' : '機車';
        if (mileage > 0) {
            mileageRateHint.innerHTML = `${typeStr}：每公里補助 $${rate}<br><span class="text-primary fw-bold">總計費：${mileage}km × $${rate} = $${cost}</span>`;
        } else {
            mileageRateHint.innerHTML = `${typeStr}：每公里補助 $${rate}`;
        }
    }

    let notesArr = [];

    const routeFees = getRouteFees();

    if (type === 'public') {
        if (hsrRadio.checked) {
            transportCost += parseFloat(hsrGoPrice.value) || 0;
            transportCost += parseFloat(hsrReturnPrice.value) || 0;
            transportCost += (routeFees.hsr.fee || 0);
            notesArr.push(`已含高鐵路程費 $${routeFees.hsr.fee}（來回${routeFees.hsr.roundTripKm}km）`);
        }
        if (busRadio.checked) {
            transportCost += parseFloat(busGoPrice.value) || 0;
            transportCost += parseFloat(busReturnPrice.value) || 0;
            transportCost += (routeFees.bus.fee || 0);
            notesArr.push(`已含客運路程費 $${routeFees.bus.fee}（來回${routeFees.bus.roundTripKm}km）`);
        }
    }

    if (notesArr.length > 0) {
        recordNote.value = notesArr.join('\n');
    } else {
        recordNote.value = "無自動路程費";
    }

    let receiptTotal = 0;
    document.querySelectorAll('.receipt-price').forEach(input => {
        receiptTotal += parseFloat(input.value) || 0;
    });

    const total = allowance + transportCost + receiptTotal;
    totalAmountInput.value = Math.round(total) || 0;
    totalAmountDisplay.textContent = Math.round(total) || 0;
}


// --- CRUD Operations ---
let bootstrapModalInstance = null;
document.addEventListener('DOMContentLoaded', () => {
    // Initialize Bootstrap Popovers
    const popoverTriggerList = [].slice.call(document.querySelectorAll('[data-bs-toggle="popover"]'));
    popoverTriggerList.map(function (popoverTriggerEl) {
        return new bootstrap.Popover(popoverTriggerEl);
    });

    // Handle info icons inside dropdowns to prevent dropdown from closing
    document.querySelectorAll('.info-icon-dropdown').forEach(icon => {
        icon.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
        });
    });



    const modalEl = document.getElementById('recordModal');
    if (modalEl) {
        bootstrapModalInstance = new bootstrap.Modal(modalEl);

        // Reset form on open if no ID (Create Mode)
        modalEl.addEventListener('show.bs.modal', (e) => {
            // Only reset if opened specifically by the FAB button.
            const isFab = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.fab');
            if (!isFab) return;

            // Reset override flag and hint on open
            delete allowanceInput.dataset.manualOverride;
            timeCalcHint.innerHTML = '';

            // Reset the form for new record
            form.reset();
            recordIdInput.value = '';
            modalTitle.textContent = '新增紀錄';
            receiptsContainer.innerHTML = '';

            // Reset equipment
            appState.currentEquipmentList = [];
            appState.currentEquipmentTotalQty = 0;
            appState.currentEquipmentNote = '';
            updateEquipmentSummaryUI();

            // Set default daily rate for new records
            appState.currentDailyRate = appState.userSettings.defaultDailyAllowance || 400;

            // Set default start/end times
            const now = new Date();
            const yyyy = now.getFullYear();
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const dd = String(now.getDate()).padStart(2, '0');

            // Construct strings for today at 07:00 and 18:00
            const defaultStart = `${yyyy}-${mm}-${dd}T07:00`;
            const defaultEnd = `${yyyy}-${mm}-${dd}T18:00`;

            document.getElementById('startTime').value = defaultStart;
            document.getElementById('endTime').value = defaultEnd;

            // Clear and add default 3 empty companion inputs
            companionsContainer.innerHTML = '';
            for(let i=1; i<=3; i++) {
                companionsContainer.appendChild(createCompanionInput('', i));
            }

            // Reset transport UI explicitly
            transportTypeSelect.value = 'none';
            updateDriverOptions();

            totalAmountDisplay.textContent = '0';

            // Directly calculate allowance (which also updates timeCalcHint and calls calculateTotal)
            calculateAllowance();
        });
    }
});


saveRecordBtn.addEventListener('click', async () => {
    if (!form.checkValidity()) {
        form.reportValidity();
        return;
    }

    if (transportTypeSelect.value === 'public' && !hsrRadio.checked && !busRadio.checked) {
        showToast('請選擇高鐵或客運', 'warning');
        return;
    }

    // Explicit auth check: must be a guest, or a logged in google user
    if (!appState.currentUser || (!appState.currentUser.isGuest && !appState.currentUser.uid)) {
        showToast('尚未登入，請先使用 Google 登入後再儲存！', 'warning');
        return;
    }

    if (!window.firebaseData) {
        showToast('系統尚未就緒，請重新整理後再試', 'warning');
        return;
    }

    try {
        saveRecordBtn.disabled = true;
        saveSpinner.classList.remove('d-none');

        const { db, storage, collection, doc, addDoc, updateDoc, serverTimestamp, ref, uploadBytes, getDownloadURL, currentUser } = window.firebaseData;

        const isEdit = !!recordIdInput.value;
        const tripName = document.getElementById('tripName').value;
        const location = document.getElementById('location').value;
        const visitingUnit = document.getElementById('visitingUnit').value;
        const startVal = startTimeInput.value;
        const endVal = endTimeInput.value;
        const allowanceVal = parseInt(allowanceInput.value) || 0;
        const leaderVal = document.getElementById('leader').value.trim();
        const companions = getCompanionsList().join(', '); // Join array into string for saving
        const transportTypeVal = transportTypeSelect.value;
        const driver = driverSelect.value;

        let mileageVal = null;
        let transportCostVal = 0;

        if ((transportTypeVal === 'car' || transportTypeVal === 'motorcycle') && driver === 'self') {
            mileageVal = parseFloat(mileageInput.value) || 0;
            const rate = parseFloat(mileageInput.dataset.rate) || 0;
            transportCostVal = Math.round(mileageVal * rate) || 0;
        }

        // Helper for file upload
        const uploadFileIfPresent = async (fileInput, oldPath, oldUrl) => {
            if (fileInput && fileInput.files.length > 0) {
                const file = fileInput.files[0];
                const filename = `receipts/${currentUser.uid}/${Date.now()}_${file.name}`;
                const storageRef = ref(storage, filename);
                await withTimeout(uploadBytes(storageRef, file), 15000, '圖片上傳逾時，請檢查網路狀態或 Firebase Storage 規則');
                const url = await getDownloadURL(storageRef);
                return { path: filename, url: url };
            }
            return { path: oldPath || null, url: oldUrl || null };
        };

        // Process Receipts
        const receipts = [];
        const receiptEls = document.querySelectorAll('#receiptsContainer .receipt-item');
        for (const el of receiptEls) {
            const name = el.querySelector('.receipt-name').value;
            const price = parseFloat(el.querySelector('.receipt-price').value) || 0;
            const fileInput = el.querySelector('.receipt-file');
            let oldPath = el.querySelector('.receipt-old-path') ? el.querySelector('.receipt-old-path').value : null;
            let oldUrl = el.querySelector('.receipt-old-url') ? el.querySelector('.receipt-old-url').value : null;

            const uploaded = await uploadFileIfPresent(fileInput, oldPath, oldUrl);
            receipts.push({ name, price, path: uploaded.path, url: uploaded.url });
        }

        // Process HSR/Bus Tickets
        let transportTypes = [];
        let tickets = {
            hsr: null,
            bus: null
        };

        if (transportTypeVal === 'public') {
            if (hsrRadio.checked) transportTypes.push('hsr');
            if (busRadio.checked) transportTypes.push('bus');

            const currentRouteFees = getRouteFees();

            if (hsrRadio.checked || hsrGoPrice.value !== '' || hsrReturnPrice.value !== '' || document.getElementById('hsrGoThumb').dataset.url || document.getElementById('hsrReturnThumb').dataset.url) {
                tickets.hsr = {
                    go: { amount: hsrGoPrice.value !== '' ? parseFloat(hsrGoPrice.value) : null, imageUrl: document.getElementById('hsrGoThumb').dataset.url || null, imagePath: document.getElementById('hsrGoThumb').dataset.path || null },
                    return: { amount: hsrReturnPrice.value !== '' ? parseFloat(hsrReturnPrice.value) : null, imageUrl: document.getElementById('hsrReturnThumb').dataset.url || null, imagePath: document.getElementById('hsrReturnThumb').dataset.path || null },
                    routeFee: currentRouteFees.hsr.fee,
                    routeKmRoundTrip: currentRouteFees.hsr.roundTripKm
                };
            }

            if (busRadio.checked || busGoPrice.value !== '' || busReturnPrice.value !== '' || document.getElementById('busGoThumb').dataset.url || document.getElementById('busReturnThumb').dataset.url) {
                tickets.bus = {
                    go: { amount: busGoPrice.value !== '' ? parseFloat(busGoPrice.value) : null, imageUrl: document.getElementById('busGoThumb').dataset.url || null, imagePath: document.getElementById('busGoThumb').dataset.path || null },
                    return: { amount: busReturnPrice.value !== '' ? parseFloat(busReturnPrice.value) : null, imageUrl: document.getElementById('busReturnThumb').dataset.url || null, imagePath: document.getElementById('busReturnThumb').dataset.path || null },
                    routeFee: currentRouteFees.bus.fee,
                    routeKmRoundTrip: currentRouteFees.bus.roundTripKm
                };
            }
        }

        if (transportTypeVal === 'public') {
            if (tickets.hsr) {
                const hsrGoUploaded = await uploadFileIfPresent(document.querySelector('.hsr-go-file'), tickets.hsr.go.imagePath, tickets.hsr.go.imageUrl);
                tickets.hsr.go.imageUrl = hsrGoUploaded.url; tickets.hsr.go.imagePath = hsrGoUploaded.path;

                const hsrReturnUploaded = await uploadFileIfPresent(document.querySelector('.hsr-return-file'), tickets.hsr.return.imagePath, tickets.hsr.return.imageUrl);
                tickets.hsr.return.imageUrl = hsrReturnUploaded.url; tickets.hsr.return.imagePath = hsrReturnUploaded.path;

                if (hsrRadio.checked) {
                    transportCostVal += (tickets.hsr.routeFee || 0);
                    transportCostVal += parseFloat(tickets.hsr.go.amount) || 0;
                    transportCostVal += parseFloat(tickets.hsr.return.amount) || 0;
                }
            }

            if (tickets.bus) {
                const busGoUploaded = await uploadFileIfPresent(document.querySelector('.bus-go-file'), tickets.bus.go.imagePath, tickets.bus.go.imageUrl);
                tickets.bus.go.imageUrl = busGoUploaded.url; tickets.bus.go.imagePath = busGoUploaded.path;

                const busReturnUploaded = await uploadFileIfPresent(document.querySelector('.bus-return-file'), tickets.bus.return.imagePath, tickets.bus.return.imageUrl);
                tickets.bus.return.imageUrl = busReturnUploaded.url; tickets.bus.return.imagePath = busReturnUploaded.path;

                if (busRadio.checked) {
                    transportCostVal += (tickets.bus.routeFee || 0);
                    transportCostVal += parseFloat(tickets.bus.go.amount) || 0;
                    transportCostVal += parseFloat(tickets.bus.return.amount) || 0;
                }
            }
        }

        const totalVal = parseInt(totalAmountInput.value) || 0;

        let equipmentList = appState.currentEquipmentList;
        let equipmentTotalQty = appState.currentEquipmentTotalQty;
        const equipmentNote = appState.currentEquipmentNote;

        const recordData = {
            userId: currentUser.uid,
            tripName,
            location,
            visitingUnit,
            startTime: startVal,
            endTime: endVal,
            allowance: allowanceVal,
            dailyAllowanceRate: appState.currentDailyRate,
            leader: leaderVal,
            companions,
            transportType: transportTypeVal,
            driver,
            mileage: mileageVal,
            transportCost: transportCostVal,
            transportCostIncludesTickets: true,
            receipts,
            totalAmount: totalVal,
            transportTypes,
            tickets,
            note: recordNote.value,
            equipmentList,
            equipmentTotalQty,
            equipmentNote
        };

        if (isEdit) {
            recordData.updatedAt = serverTimestamp();
            const docRef = doc(db, 'records', recordIdInput.value);
            await withTimeout(updateDoc(docRef, recordData), 15000, '更新紀錄逾時，請檢查網路狀態或 Firestore 規則');
            logAction('update', tripName);
        } else {
            recordData.isSettled = false;
            recordData.settledAt = null;
            recordData.createdAt = serverTimestamp();
            await withTimeout(addDoc(collection(db, 'records'), recordData), 15000, '新增紀錄逾時，請檢查網路狀態或 Firestore 規則');
            logAction('create', tripName);
        }

        const modalEl = document.getElementById('recordModal');
        if (modalEl) {
            const modalInstance = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
            modalInstance.hide();
        }
        showToast(isEdit ? '已更新出差紀錄' : '已新增出差紀錄', 'success');

    } catch (error) {
        console.error("Save error:", error.code, error.message, error);

        let errorMsg = `儲存失敗：\n${error.message}`;
        if (error.code === 'permission-denied' || (error.message && error.message.includes('permission'))) {
            errorMsg = "Firebase 權限不足，請到 Console 設定 Firestore / Storage 規則。\n詳細：" + error.message;
        } else if (error.message && error.message.includes('逾時')) {
            errorMsg = error.message;
        } else if (error.code === 'unavailable' || error.message.includes('network')) {
            errorMsg = "網路連線異常，請檢查您的網路狀態。";
        }

        showToast(errorMsg, 'danger');
    } finally {
        saveRecordBtn.disabled = false;
        saveSpinner.classList.add('d-none');
    }
});


// Load & Display Records
let unsubscribeRecords = null;
window.addEventListener('authReady', () => {
    loadSettings();
    const { db, collection, query, where, orderBy, onSnapshot, currentUser } = window.firebaseData;

    if (unsubscribeRecords) unsubscribeRecords();

    const loadingIndicator = document.getElementById('loadingIndicator');
    loadingIndicator.style.display = 'block';
    recordsContainer.innerHTML = '';

    // Also load locations
    loadLocations();

    const q = query(
        collection(db, 'records'),
        where('userId', '==', currentUser.uid),
        orderBy('createdAt', 'desc')
    );

    unsubscribeRecords = onSnapshot(q, async (snapshot) => {
        loadingIndicator.style.display = 'none';
        recordsContainer.innerHTML = '';
        appState.currentRecords = [];
        let unsettledTotal = 0;

        snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const record = { id: docSnap.id, ...data };
            appState.currentRecords.push(record);

            if (!record.isSettled) unsettledTotal += record.totalAmount;
        });

        // Use the new render function to apply active filters/search queries
        if (typeof renderFilteredRecordsList === 'function') {
            renderFilteredRecordsList();
        } else {
            appState.currentRecords.forEach(r => renderRecordCard(r));
        }

        updateFormSuggestions();

        if (unsettledTotal > 0) {
            unsettledBadgeBtn.textContent = `未入帳 $${unsettledTotal.toLocaleString()}`;
            unsettledBadgeBtn.className = 'btn btn-sm btn-danger rounded-pill px-3 me-2 fw-bold shadow-sm';
        } else {
            unsettledBadgeBtn.textContent = '未入帳 $0';
            unsettledBadgeBtn.className = 'btn btn-sm btn-secondary rounded-pill px-3 me-2 fw-bold shadow-sm opacity-50';
        }

        if (btnCalendar.checked) {
            renderCustomCalendar();
        }

        if (statsViewWrapper && statsViewWrapper.style.display !== 'none' && typeof calculateAndRenderStats === 'function') {
            calculateAndRenderStats();
        }

        // Also ensure audit logs are pre-fetched and available when switching
        fetchAndRenderAuditLogs();

        await cleanupOldImages(appState.currentRecords);
    });
});


const renderRecordCard = (record, container = recordsContainer) => {
    const col = document.createElement('div');
    col.className = 'col-12 col-md-6 col-lg-4';

    const typeMap = { 'car': '自行開車', 'motorcycle': '自行騎車', 'public': '大眾/其他' };

    let totalTransportDisplay = getCompleteTransportCost(record);

    let detailsHtml = '';
    if (record.leader) {
        detailsHtml += `<div class="text-muted small">帶隊官：${escapeHtml(record.leader)}</div>`;
    }

    if (record.companions) {
        let companionsArr = [];
        if (Array.isArray(record.companions)) {
            companionsArr = record.companions.filter(Boolean);
        } else if (typeof record.companions === 'string' && record.companions.trim() !== '') {
            companionsArr = record.companions.split(',').map(s => s.trim()).filter(Boolean);
        }

        if (companionsArr.length > 0) {
            detailsHtml += `<div class="text-muted small">同行人員：${escapeHtml(companionsArr.join(', '))}</div>`;
        }
    }

    const isSelfDrive = (record.transportType === 'car' || record.transportType === 'motorcycle') && record.driver === 'self';
    const mileageCost = isSelfDrive ? (parseFloat(record.transportCost) || 0) : 0;

    if (record.transportType === 'car' || record.transportType === 'motorcycle') {
        if (isSelfDrive && mileageCost > 0) {
            detailsHtml += `<div class="text-muted small">駕駛：${escapeHtml(record.driver === 'self' ? '自己' : record.driver)} (里程: ${record.mileage || 0}km)　<span class="text-primary">里程補助 $${mileageCost}</span></div>`;
        } else {
            detailsHtml += `<div class="text-muted small">駕駛：${escapeHtml(record.driver === 'self' ? '自己' : record.driver)} (里程: ${record.mileage || 0}km)</div>`;
        }
    }

    // Equipment Display
    if (record.equipmentList && record.equipmentTotalQty > 0) {
        let equipmentStr = '';
        const eqCount = record.equipmentList.length;
        const displayList = record.equipmentList.slice(0, 3).map(eq => `${eq.name}×${eq.qty}`);

        equipmentStr = displayList.join('、');
        if (eqCount > 3) {
            equipmentStr += '...';
        }
        equipmentStr += `（共 ${record.equipmentTotalQty} 門）`;

        detailsHtml += `<div class="text-muted small">驗證裝備：${escapeHtml(equipmentStr)}</div>`;
    }

    if (record.note && record.note !== "無自動路程費") {
        const notes = record.note.split('\n');
        notes.forEach(n => {
            detailsHtml += `<div class="text-muted small">${escapeHtml(n)}</div>`;
        });
    }

    // Aggregate public transport types for display label
    let publicTransportStr = [];
    if (record.transportTypes) {
        if (record.transportTypes.includes('hsr')) publicTransportStr.push('高鐵');
        if (record.transportTypes.includes('bus')) publicTransportStr.push('客運');
    } else if (record.transportType === 'public') {
        publicTransportStr.push('大眾/其他'); // Legacy fallback
    }
    const ptLabel = publicTransportStr.length > 0 ? publicTransportStr.join('/') : '';
    const mainTypeLabel = typeMap[record.transportType] || '';

    // Combine labels
    let comboLabel = [mainTypeLabel, ptLabel].filter(Boolean).join(' + ');
    if (!comboLabel) comboLabel = '無';

    let receiptSum = 0;
    if (record.receipts && record.receipts.length > 0) {
        receiptSum = record.receipts.reduce((sum, r) => sum + (parseFloat(r.price) || 0), 0);
    }
    const allTicketsAndReceipts = totalTransportDisplay + receiptSum;

    let hasTicketAmount = false;
    if (record.tickets) {
        if (record.tickets.hsr) {
            if ((record.tickets.hsr.go && record.tickets.hsr.go.amount > 0) || (record.tickets.hsr.return && record.tickets.hsr.return.amount > 0)) {
                hasTicketAmount = true;
            }
        }
        if (record.tickets.bus) {
            if ((record.tickets.bus.go && record.tickets.bus.go.amount > 0) || (record.tickets.bus.return && record.tickets.bus.return.amount > 0)) {
                hasTicketAmount = true;
            }
        }
    }

    const hasReceipts = record.receipts && record.receipts.length > 0;
    const hasTicketsHint = (hasTicketAmount || hasReceipts) ? ' (含票價與發票)' : '';

    let receiptsHtml = '';

    let allReceipts = [];

    if (record.tickets) {
        if (record.tickets.hsr) {
            if (record.tickets.hsr.go && (record.tickets.hsr.go.amount > 0 || record.tickets.hsr.go.imageUrl)) {
                allReceipts.push({ name: '高鐵去程', price: record.tickets.hsr.go.amount || 0, url: record.tickets.hsr.go.imageUrl });
            }
            if (record.tickets.hsr.return && (record.tickets.hsr.return.amount > 0 || record.tickets.hsr.return.imageUrl)) {
                allReceipts.push({ name: '高鐵回程', price: record.tickets.hsr.return.amount || 0, url: record.tickets.hsr.return.imageUrl });
            }
        }
        if (record.tickets.bus) {
            if (record.tickets.bus.go && (record.tickets.bus.go.amount > 0 || record.tickets.bus.go.imageUrl)) {
                allReceipts.push({ name: '客運去程', price: record.tickets.bus.go.amount || 0, url: record.tickets.bus.go.imageUrl });
            }
            if (record.tickets.bus.return && (record.tickets.bus.return.amount > 0 || record.tickets.bus.return.imageUrl)) {
                allReceipts.push({ name: '客運回程', price: record.tickets.bus.return.amount || 0, url: record.tickets.bus.return.imageUrl });
            }
        }
    }

    if (record.receipts && record.receipts.length > 0) {
        allReceipts.push(...record.receipts);
    }

    if (allReceipts.length > 0) {
        receiptsHtml += `<div class="mt-2 pt-2 border-top" style="border-color: var(--border-color) !important;">`;
        allReceipts.forEach(r => {
            if (r.url) {
                receiptsHtml += `<div class="d-flex justify-content-between text-muted small">
                    <span><a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer" class="text-decoration-none"><i class="bi bi-file-earmark-image me-1"></i>${escapeHtml(r.name)}</a></span>
                    <span>$${r.price}</span>
                </div>`;
            } else {
                receiptsHtml += `<div class="d-flex justify-content-between text-muted small">
                    <span>${escapeHtml(r.name)}</span>
                    <span>$${r.price}</span>
                </div>`;
            }
        });
        receiptsHtml += `</div>`;
    }

    let statusHtml = '';
    if (record.isSettled) {
        let settledStr = '已入帳';
        if (record.settledAt) {
            // Check if it's a date string or timestamp, format to YYYY/MM/DD
            const d = new Date(record.settledAt);
            if (!isNaN(d.getTime())) {
                const yyyy = d.getFullYear();
                const mm = String(d.getMonth() + 1).padStart(2, '0');
                const dd = String(d.getDate()).padStart(2, '0');
                settledStr = `已入帳於 ${yyyy}/${mm}/${dd}`;
            }
        }
        statusHtml = `<span class="badge bg-success rounded-pill px-2">${settledStr}</span>`;
    }

    let cardClass = record.isSettled ? 'card record-card status-settled bg-custom-card text-main-custom' : 'card record-card bg-custom-card text-main-custom';

    const expectedAmount = getExpectedAmount(record);
    const actualSettledAmount = getActualSettledAmount(record);
    const settlementDiff = getSettlementDiff(record);

    // settled logic
    let actionBtnHtml = '';
    if (record.isSettled) {
        const diffDays = Math.ceil(Math.abs(new Date() - (record.settledAt ? new Date(record.settledAt) : new Date())) / (1000 * 60 * 60 * 24));
        const editSettleBtn = `<button class="btn btn-sm btn-outline-success flex-fill toggle-settle-btn rounded-pill fw-bold" data-id="${record.id}" data-action="edit-settle"><i class="bi bi-cash-coin"></i> 修改實際入帳</button>`;
        if (diffDays <= 30) {
            actionBtnHtml = `
                <div class="d-flex gap-2 mt-2">
                    ${editSettleBtn}
                    <button class="btn btn-sm btn-outline-secondary flex-fill toggle-settle-btn rounded-pill fw-bold" data-id="${record.id}" data-action="undo"><i class="bi bi-arrow-counterclockwise"></i> 復原未入帳</button>
                </div>`;
        } else {
            actionBtnHtml = `<div class="d-flex mt-2">${editSettleBtn}</div>`;
        }
    } else {
        actionBtnHtml = `<button class="btn btn-sm btn-outline-primary w-100 mt-3 toggle-settle-btn rounded-pill fw-bold" data-id="${record.id}" data-action="settle"><i class="bi bi-check2-circle"></i> 標記為已入帳</button>`;
    }

    let totalsHtml = '';
    if (record.isSettled) {
        const diffClass = getDiffColorClass(settlementDiff);
        const diffLabel = settlementDiff === 0 ? '$0（金額相符）' : formatSignedCurrency(settlementDiff);
        totalsHtml = `
            <div class="mt-3 reconcile-summary-box">
                <div class="d-flex justify-content-between align-items-center small mb-1">
                    <span class="text-muted">應入帳（原紀錄）</span>
                    <span class="fw-bold text-main-custom">$${expectedAmount.toLocaleString()}</span>
                </div>
                <div class="d-flex justify-content-between align-items-center small mb-1">
                    <span class="text-muted">實際入帳</span>
                    <span class="fw-bold text-success fs-6">$${actualSettledAmount.toLocaleString()}</span>
                </div>
                <div class="d-flex justify-content-between align-items-center small pt-1 mt-1 border-top" style="border-color: var(--border-color) !important;">
                    <span class="text-muted fw-bold">金額落差</span>
                    <span class="fw-bold ${diffClass}">${diffLabel}</span>
                </div>
            </div>
        `;
    } else {
        totalsHtml = `
            <div class="mt-3 pt-2 border-top d-flex justify-content-between align-items-center" style="border-color: var(--border-color) !important;">
                <span class="fw-bold text-main-custom">總計（應入帳）</span>
                <div class="text-end">
                    <span class="fw-bold text-danger fs-5">$${expectedAmount.toLocaleString()}</span>
                </div>
            </div>
        `;
    }

    const matchedLocation = findMatchingSavedLocation(record.location);
    const navLinkHtml = matchedLocation
        ? ` <a href="${escapeHtml(matchedLocation.mapUrl)}" target="_blank" rel="noopener noreferrer" class="badge bg-primary bg-opacity-10 text-primary border border-primary border-opacity-25 text-decoration-none rounded-pill ms-1" title="開啟陣地導航"><i class="bi bi-cursor-fill me-1"></i>導航</a>`
        : '';

    col.innerHTML = `
        <div class="${cardClass}">
            <div class="card-body">
                <div class="d-flex justify-content-between align-items-start mb-2">
                    <h5 class="card-title fw-bold m-0 text-truncate text-main-custom">${escapeHtml(record.tripName)}</h5>
                    ${statusHtml}
                </div>
                <div class="small text-primary mb-2 d-flex align-items-center flex-wrap gap-1">
                    <span><i class="bi bi-geo-alt-fill me-1"></i>${escapeHtml(record.location)} ${record.visitingUnit ? '('+escapeHtml(record.visitingUnit)+')' : ''}</span>${navLinkHtml}
                </div>
                <div class="small text-muted mb-2"><i class="bi bi-clock me-1"></i>${record.startTime.replace('T', ' ')} ~<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;${record.endTime.replace('T', ' ')}</div>

                <div class="d-flex justify-content-between text-muted small border-top pt-2 mt-2" style="border-color: var(--border-color) !important;">
                    <span>雜費</span><span>$${record.allowance}</span>
                </div>
                ${isSelfDrive ? (receiptSum > 0 ? `<div class="d-flex justify-content-between text-muted small"><span>發票合計</span><span>$${receiptSum}</span></div>` : '') : `<div class="d-flex justify-content-between text-muted small"><span>車票與發票合計</span><span>$${allTicketsAndReceipts}${hasTicketsHint}</span></div>`}
                ${detailsHtml}
                ${receiptsHtml}

                ${totalsHtml}

                <div class="d-flex gap-2 mt-3">
                    <button class="btn btn-custom-light btn-sm flex-fill edit-record-btn text-primary fw-bold rounded-pill" data-id="${record.id}"><i class="bi bi-pencil-square"></i> 編輯</button>
                    <button class="btn btn-custom-light btn-sm flex-fill delete-record-btn text-danger fw-bold rounded-pill" data-id="${record.id}" data-trip="${escapeHtml(record.tripName)}"><i class="bi bi-trash"></i> 刪除</button>
                </div>
                ${actionBtnHtml}
            </div>
        </div>
    `;
    container.appendChild(col);
};

// Handle Settle/Edit-Settle Modal State & Live Preview
let pendingSettleDocId = null;
let pendingSettleMode = 'settle';
let pendingSettleExpected = 0;
const settleDateModal = new bootstrap.Modal(document.getElementById('settleDateModal'));

const updateSettleDiffPreview = () => {
    const expectedEl = document.getElementById('settleExpectedDisplay');
    const previewEl = document.getElementById('settleDiffPreview');
    const amountInput = document.getElementById('settleAmountInput');
    if (!expectedEl || !previewEl || !amountInput) return;

    expectedEl.textContent = `$${pendingSettleExpected.toLocaleString()}`;
    const entered = parseFloat(amountInput.value);
    if (isNaN(entered)) {
        previewEl.className = 'fw-bold diff-zero';
        previewEl.textContent = '--';
        return;
    }

    const diff = entered - pendingSettleExpected;
    previewEl.className = `fw-bold ${getDiffColorClass(diff)}`;
    if (diff < 0) {
        previewEl.textContent = `${formatSignedCurrency(diff)}（少入帳）`;
    } else if (diff > 0) {
        previewEl.textContent = `${formatSignedCurrency(diff)}（多入帳）`;
    } else {
        previewEl.textContent = '$0（金額相符）';
    }
};

const settleAmountInputEl = document.getElementById('settleAmountInput');
if (settleAmountInputEl) {
    settleAmountInputEl.addEventListener('input', updateSettleDiffPreview);
}

const openSettleModal = (docId, mode = 'settle') => {
    const record = appState.currentRecords.find(r => r.id === docId);
    if (!record) return;

    pendingSettleDocId = docId;
    pendingSettleMode = mode;
    pendingSettleExpected = getExpectedAmount(record);

    const modalTitleEl = document.getElementById('settleDateModalLabel');
    if (modalTitleEl) {
        modalTitleEl.textContent = mode === 'edit-settle' ? '修改實際入帳資訊' : '標記為已入帳';
    }

    const initialDate = (mode === 'edit-settle' && record.settledAt)
        ? formatDateInputLocal(record.settledAt)
        : formatDateInputLocal(new Date());
    document.getElementById('settleDateInput').value = initialDate;

    const amountInput = document.getElementById('settleAmountInput');
    if (amountInput) {
        const initialAmount = (typeof record.settledAmount === 'number' && !isNaN(record.settledAmount))
            ? record.settledAmount
            : pendingSettleExpected;
        amountInput.value = initialAmount;
    }

    updateSettleDiffPreview();
    settleDateModal.show();
};

// Handle Settle Date Confirmation
document.getElementById('confirmSettleBtn').addEventListener('click', async () => {
    if (!pendingSettleDocId) return;

    const settleDateStr = document.getElementById('settleDateInput').value;
    if (!settleDateStr) {
        showToast('請選擇入帳日期', 'warning');
        return;
    }

    const settleAmountStr = document.getElementById('settleAmountInput').value;
    const settleAmount = parseFloat(settleAmountStr);
    if (isNaN(settleAmount) || settleAmount < 0) {
        showToast('請輸入實際入帳金額', 'warning');
        return;
    }

    if (!window.firebaseData) {
        showToast('系統尚未就緒，請重新整理後再試', 'warning');
        return;
    }

    const confirmBtn = document.getElementById('confirmSettleBtn');

    try {
        confirmBtn.disabled = true;
        const { db, doc, updateDoc } = window.firebaseData;

        // Use noon local time to prevent off-by-one day shifts across timezones
        const settleDateObj = new Date(`${settleDateStr}T12:00:00`);
        await updateDoc(doc(db, 'records', pendingSettleDocId), {
            isSettled: true,
            settledAt: settleDateObj.toISOString(),
            settledAmount: settleAmount
        });

        const record = appState.currentRecords.find(r => r.id === pendingSettleDocId);
        if (record) {
            const actionType = pendingSettleMode === 'edit-settle' ? 'update_settle' : 'settle';
            logAction(actionType, record.tripName, {
                settledDate: settleDateStr.replace(/-/g, '/'),
                settledAmount: settleAmount,
                expectedAmount: getExpectedAmount(record)
            });
        }

        settleDateModal.hide();
        showToast(pendingSettleMode === 'edit-settle' ? '已更新實際入帳資訊' : '已標記為已入帳', 'success');

    } catch (error) {
        console.error("Settle error:", error);
        showToast('更新狀態失敗：' + error.message, 'danger');
    } finally {
        confirmBtn.disabled = false;
        pendingSettleDocId = null;
        pendingSettleMode = 'settle';
    }
});

// Handle Settle/Edit-Settle/Undo Toggle
document.getElementById('dashboardView').addEventListener('click', async (e) => {
    const settleBtn = e.target.closest('.toggle-settle-btn');
    if (settleBtn) {
        const docId = settleBtn.dataset.id;
        const action = settleBtn.dataset.action;

        if (action === 'settle' || action === 'edit-settle') {
            openSettleModal(docId, action);
        } else if (action === 'undo') {
            // Undo immediately
            const { db, doc, updateDoc } = window.firebaseData;
            try {
                settleBtn.disabled = true;
                await updateDoc(doc(db, 'records', docId), {
                    isSettled: false,
                    settledAt: null,
                    settledAmount: null
                });

                const record = appState.currentRecords.find(r => r.id === docId);
                if (record) {
                    logAction('unsettle', record.tripName);
                }
                showToast('已復原為未入帳', 'info');
            } catch (error) {
                showToast('更新狀態失敗：' + error.message, 'danger');
                settleBtn.disabled = false;
            }
        }
        return;
    }

    const editBtn = e.target.closest('.edit-record-btn');
    if (editBtn) {
        const id = editBtn.dataset.id;
        const record = appState.currentRecords.find(r => r.id === id);
        if (record) openEditModal(record);
        return;
    }

    const deleteBtn = e.target.closest('.delete-record-btn');
    if (deleteBtn) {
        const id = deleteBtn.dataset.id;
        const tripName = deleteBtn.dataset.trip;
        openDeleteConfirmModal(id, tripName);
    }
});

let deleteModalInstance = null;
let currentDeleteId = null;
let currentDeleteTripName = null;

const openDeleteConfirmModal = (id, tripName) => {
    currentDeleteId = id;
    currentDeleteTripName = tripName;
    const modalEl = document.getElementById('deleteConfirmModal');
    if (!deleteModalInstance) {
        deleteModalInstance = new bootstrap.Modal(modalEl);
    }
    document.getElementById('deleteSpinner').classList.add('d-none');
    document.getElementById('confirmDeleteBtn').disabled = false;
    deleteModalInstance.show();
};

document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    if (!currentDeleteId) return;

    const { db, doc, deleteDoc } = window.firebaseData;
    const btn = document.getElementById('confirmDeleteBtn');
    const spinner = document.getElementById('deleteSpinner');

    try {
        btn.disabled = true;
        spinner.classList.remove('d-none');

        await deleteDoc(doc(db, 'records', currentDeleteId));
        // Note: the associated images will be orphaned in storage initially,
        // but this behavior is consistent with the app's existing cleanup logic
        // which could be extended later to handle immediate deletion if needed.

        // Log the deletion action
        if (typeof logAction === 'function') {
            logAction('delete', currentDeleteTripName);
        }

        deleteModalInstance.hide();
        currentDeleteId = null;
        currentDeleteTripName = null;
        showToast('已刪除出差紀錄', 'success');
    } catch (error) {
        showToast('刪除失敗：' + error.message, 'danger');
        btn.disabled = false;
        spinner.classList.add('d-none');
    }
});


const openEditModal = (record) => {
    recordIdInput.value = record.id;
    modalTitle.textContent = '編輯紀錄';

    // Set daily rate for this record (fallback to global setting, then 400)
    appState.currentDailyRate = record.dailyAllowanceRate || appState.userSettings.defaultDailyAllowance || 400;

    document.getElementById('tripName').value = record.tripName || '';
    document.getElementById('location').value = record.location || '';
    document.getElementById('visitingUnit').value = record.visitingUnit || '';
    startTimeInput.value = record.startTime || '';
    endTimeInput.value = record.endTime || '';
    document.getElementById('leader').value = record.leader || '';

    // Reset and populate equipment
    appState.currentEquipmentList = Array.isArray(record.equipmentList) ? record.equipmentList : [];
    appState.currentEquipmentTotalQty = record.equipmentTotalQty || 0;
    appState.currentEquipmentNote = record.equipmentNote || '';
    updateEquipmentSummaryUI();

    // Clear and populate companions
    companionsContainer.innerHTML = '';
    let companionsList = [];
    if (Array.isArray(record.companions)) {
        companionsList = record.companions;
    } else if (typeof record.companions === 'string' && record.companions.trim() !== '') {
        companionsList = record.companions.split(',').map(s => s.trim());
    }
    // Ensure at least 3 inputs are shown initially, like a fresh form
    const totalInputs = Math.max(3, companionsList.length);
    for(let i=0; i<totalInputs; i++) {
        companionsContainer.appendChild(createCompanionInput(companionsList[i] || '', i + 1));
    }

    transportTypeSelect.value = record.transportType || '';
    updateDriverOptions();

    if (record.driver) driverSelect.value = record.driver;
    handleDriverChange();

    if (record.mileage !== null) mileageInput.value = record.mileage;
    isRoundTripActive = false;
    roundTripBtn.classList.remove('active', 'btn-secondary');
    roundTripBtn.classList.add('btn-outline-secondary');

    // Handle public transit selections & tickets without triggering event listeners that clear them
    let transportTypes = [];
    if (record.transportType === 'public') {
        transportTypes = record.transportTypes || [];

        // Legacy fallback inference if transportTypes is empty but tickets exist
        if (transportTypes.length === 0 && record.tickets) {
            if (record.tickets.hsr && ((record.tickets.hsr.go && (record.tickets.hsr.go.amount !== undefined && record.tickets.hsr.go.amount !== null || record.tickets.hsr.go.imageUrl)) || (record.tickets.hsr.return && (record.tickets.hsr.return.amount !== undefined && record.tickets.hsr.return.amount !== null || record.tickets.hsr.return.imageUrl)))) {
                transportTypes.push('hsr');
            }
            if (record.tickets.bus && ((record.tickets.bus.go && (record.tickets.bus.go.amount !== undefined && record.tickets.bus.go.amount !== null || record.tickets.bus.go.imageUrl)) || (record.tickets.bus.return && (record.tickets.bus.return.amount !== undefined && record.tickets.bus.return.amount !== null || record.tickets.bus.return.imageUrl)))) {
                transportTypes.push('bus');
            }
        }
    }

    // Set checkboxes and show sections manually
    hsrRadio.checked = transportTypes.includes('hsr');
    busRadio.checked = transportTypes.includes('bus');

    if (hsrRadio.checked) hsrSection.classList.add('show');
    else hsrSection.classList.remove('show');

    if (busRadio.checked) busSection.classList.add('show');
    else busSection.classList.remove('show');

    clearPublicTransitBtn.style.display = (hsrRadio.checked || busRadio.checked) ? 'inline-block' : 'none';

    // Helper to setup ticket UI
    const setupTicketUI = (ticketData, priceInputId, thumbContainerId) => {
        const priceInput = document.getElementById(priceInputId);
        const thumbContainer = document.getElementById(thumbContainerId);

        if (ticketData) {
            if (ticketData.amount !== undefined && ticketData.amount !== null && String(ticketData.amount).trim() !== '') {
                priceInput.value = ticketData.amount;
            } else {
                priceInput.value = '';
            }

            if (ticketData.imageUrl) {
                thumbContainer.innerHTML = `<img src="${ticketData.imageUrl}" class="img-thumbnail mt-2" style="max-height: 100px;">`;
                thumbContainer.dataset.url = ticketData.imageUrl;
                thumbContainer.dataset.path = ticketData.imagePath || '';
            } else if (ticketData.amount > 0 && ticketData.imagePath === null) {
                // If there's an amount and the imagePath is explicitly null (likely cleaned up)
                thumbContainer.innerHTML = `<span class="badge bg-secondary mt-2">圖片已清除</span>`;
                thumbContainer.dataset.url = '';
                thumbContainer.dataset.path = '';
            } else {
                thumbContainer.innerHTML = '';
                thumbContainer.dataset.url = '';
                thumbContainer.dataset.path = '';
            }
        } else {
            priceInput.value = '';
            thumbContainer.innerHTML = '';
            thumbContainer.dataset.url = '';
            thumbContainer.dataset.path = '';
        }
    };

    if (record.transportType === 'public' && record.tickets) {
        if (record.tickets.hsr) {
            setupTicketUI(record.tickets.hsr.go, 'hsrGoPrice', 'hsrGoThumb');
            setupTicketUI(record.tickets.hsr.return, 'hsrReturnPrice', 'hsrReturnThumb');
        } else {
            setupTicketUI(null, 'hsrGoPrice', 'hsrGoThumb');
            setupTicketUI(null, 'hsrReturnPrice', 'hsrReturnThumb');
        }
        if (record.tickets.bus) {
            setupTicketUI(record.tickets.bus.go, 'busGoPrice', 'busGoThumb');
            setupTicketUI(record.tickets.bus.return, 'busReturnPrice', 'busReturnThumb');
        } else {
            setupTicketUI(null, 'busGoPrice', 'busGoThumb');
            setupTicketUI(null, 'busReturnPrice', 'busReturnThumb');
        }
    } else {
        setupTicketUI(null, 'hsrGoPrice', 'hsrGoThumb');
        setupTicketUI(null, 'hsrReturnPrice', 'hsrReturnThumb');
        setupTicketUI(null, 'busGoPrice', 'busGoThumb');
        setupTicketUI(null, 'busReturnPrice', 'busReturnThumb');
    }

    calculateTotal();

    receiptsContainer.innerHTML = '';
    if (record.receipts) {
        record.receipts.forEach(r => {
            receiptsContainer.appendChild(createReceiptEl(r));
        });
    }

    // Calculate system total to get the baseline estimate, but don't apply it to UI yet
    const systemEst = calculateAllowance(true);
    allowanceInput.dataset.systemEstimate = systemEst;

    if (record.allowance !== undefined && record.allowance !== null && String(record.allowance) !== String(systemEst)) {
        // If the saved allowance differs from what the system calculates NOW, it means it was manually overridden.
        allowanceInput.value = record.allowance;
        allowanceInput.dataset.manualOverride = 'true';
        timeCalcHint.innerHTML = `<span class="badge bg-warning text-dark">手動修改</span> 已手動調整雜費（原系統估算為 ${systemEst}）`;
    } else {
        // Safe to use system default
        delete allowanceInput.dataset.manualOverride;
        calculateAllowance(); // Force UI update
    }

    calculateTotal(); // updates total

    if (bootstrapModalInstance) bootstrapModalInstance.show();
};


const cleanupOldImages = async (records) => {
    const { db, storage, doc, updateDoc, ref, deleteObject } = window.firebaseData;
    const now = new Date();
    for (const record of records) {
        if (record.isSettled && record.settledAt) {
            const diffDays = Math.ceil(Math.abs(now - new Date(record.settledAt)) / (1000 * 60 * 60 * 24));
            if (diffDays > 30) {
                let updatedReceipts = false;
                let updatedTickets = false;

                // Cleanup Receipts
                if (record.receipts) {
                    const newReceipts = [...record.receipts];
                    for (let i = 0; i < newReceipts.length; i++) {
                        const r = newReceipts[i];
                        if (r.path && r.url) {
                            try {
                                await deleteObject(ref(storage, r.path));
                                newReceipts[i].path = null;
                                newReceipts[i].url = null;
                                updatedReceipts = true;
                            } catch (e) {
                                console.error('Failed to delete receipt image', e);
                            }
                        }
                    }
                    if (updatedReceipts) {
                        await updateDoc(doc(db, 'records', record.id), { receipts: newReceipts });
                    }
                }

                // Cleanup Tickets
                if (record.tickets) {
                    const newTickets = JSON.parse(JSON.stringify(record.tickets)); // Deep clone
                    const checkAndDeleteTicketImage = async (ticketNode) => {
                        if (ticketNode && ticketNode.imagePath) {
                            try {
                                await deleteObject(ref(storage, ticketNode.imagePath));
                                ticketNode.imagePath = null;
                                ticketNode.imageUrl = null;
                                updatedTickets = true;
                            } catch (e) {
                                console.error('Failed to delete ticket image', e);
                            }
                        }
                    };

                    if (newTickets.hsr) {
                        await checkAndDeleteTicketImage(newTickets.hsr.go);
                        await checkAndDeleteTicketImage(newTickets.hsr.return);
                    }
                    if (newTickets.bus) {
                        await checkAndDeleteTicketImage(newTickets.bus.go);
                        await checkAndDeleteTicketImage(newTickets.bus.return);
                    }

                    if (updatedTickets) {
                        await updateDoc(doc(db, 'records', record.id), { tickets: newTickets });
                    }
                }
            }
        }
    }
};


// --- Search and Filter Logic for List View ---
const renderFilteredRecordsList = () => {
    recordsContainer.innerHTML = '';

    if (!appState.currentRecords || appState.currentRecords.length === 0) {
        recordsContainer.innerHTML = `
            <div class="col-12 text-center py-5">
                <i class="bi bi-folder2-open text-muted mb-3 d-block" style="font-size: 4rem; opacity: 0.5;"></i>
                <h5 class="fw-bold text-main-custom">目前尚無差旅紀錄</h5>
                <p class="text-muted small mb-4">點擊右下角的 ＋ 按鈕，新增您的第一筆任務紀錄吧！</p>
            </div>
        `;
        return;
    }

    const keyword = searchInput ? searchInput.value.toLowerCase().trim() : '';
    const statusFilter = statusFilterSelect ? statusFilterSelect.value : 'all';

    const results = appState.currentRecords.filter(r => {
        // Status Filter
        if (statusFilter === 'settled' && !r.isSettled) return false;
        if (statusFilter === 'unsettled' && r.isSettled) return false;
        if (statusFilter === 'discrepancy' && (!r.isSettled || getSettlementDiff(r) === 0)) return false;

        // Keyword Filter
        if (keyword) {
            const tripNameMatch = r.tripName && r.tripName.toLowerCase().includes(keyword);
            const locationMatch = r.location && r.location.toLowerCase().includes(keyword);
            const unitMatch = r.visitingUnit && r.visitingUnit.toLowerCase().includes(keyword);

            if (!tripNameMatch && !locationMatch && !unitMatch) return false;
        }

        return true;
    });

    if (results.length === 0) {
        recordsContainer.innerHTML = `
            <div class="col-12 text-center text-muted py-5">
                <i class="bi bi-search" style="font-size: 2.5rem; opacity: 0.5;"></i>
                <h6 class="mt-3 fw-bold">找不到符合條件的紀錄</h6>
                <p class="small mb-0">請嘗試更換關鍵字或篩選狀態。</p>
            </div>
        `;
    } else {
        // Group by month
        const groups = {};
        // Sort descending by start time so newest is first
        results.sort((a, b) => new Date(b.startTime) - new Date(a.startTime));

        results.forEach(r => {
            const date = new Date(r.startTime);
            const monthKey = `${date.getFullYear()}年 ${String(date.getMonth() + 1).padStart(2, '0')}月`;
            if (!groups[monthKey]) groups[monthKey] = [];
            groups[monthKey].push(r);
        });

        const accordionId = 'recordsAccordion';
        let html = `<div class="accordion w-100" id="${accordionId}">`;

        // Ensure month keys are sorted descending as well
        const sortedMonths = Object.keys(groups).sort((a, b) => {
            // Replace strings to get format like 202305 to sort numerically
            const aNum = parseInt(a.replace('年 ', '').replace('月', ''));
            const bNum = parseInt(b.replace('年 ', '').replace('月', ''));
            return bNum - aNum;
        });

        // They should all be collapsed by default according to the new request
        sortedMonths.forEach((month, index) => {
            // Need a valid ID for Bootstrap collapse without spaces
            const collapseId = `collapseMonth_${index}`;
            const headerId = `headingMonth_${index}`;

            html += `
            <div class="accordion-item bg-transparent border-0 mb-3">
                <h2 class="accordion-header" id="${headerId}">
                    <button class="accordion-button collapsed bg-custom-light text-main-custom fw-bold rounded-4 shadow-sm" type="button" data-bs-toggle="collapse" data-bs-target="#${collapseId}" aria-expanded="false" aria-controls="${collapseId}" style="border: none;">
                        <i class="bi bi-calendar-check me-2 text-primary"></i> ${month} <span class="badge bg-primary rounded-pill ms-2">${groups[month].length}</span>
                    </button>
                </h2>
                <div id="${collapseId}" class="accordion-collapse collapse" aria-labelledby="${headerId}">
                    <div class="accordion-body px-0 py-3">
                        <div class="row g-3" id="groupContainer_${index}"></div>
                    </div>
                </div>
            </div>`;
        });
        html += `</div>`;
        recordsContainer.innerHTML = html;

        // Now append cards to their respective containers
        sortedMonths.forEach((month, index) => {
            const container = document.getElementById(`groupContainer_${index}`);
            groups[month].forEach(r => {
                renderRecordCard(r, container);
            });
        });
    }
};

if (searchInput) {
    searchInput.addEventListener('input', renderFilteredRecordsList);
}
if (statusFilterSelect) {
    statusFilterSelect.addEventListener('change', renderFilteredRecordsList);
}

// Click unsettled badge to filter list
unsettledBadgeBtn.addEventListener('click', () => {
    // Switch to List View via existing mechanisms
    document.getElementById('dashboardView').style.display = 'block';
    btnList.checked = true;
    updateSegmentSlider();
    restoreMainViews();

    // Set filter and trigger render
    statusFilterSelect.value = 'unsettled';
    renderFilteredRecordsList();
});


// --- Initialize Extracted Feature Modules ---
initCalendar(renderRecordCard);
initCsvExport();
initStats();
initLocations(() => {
    if (appState.currentRecords && appState.currentRecords.length > 0 && typeof renderFilteredRecordsList === 'function') {
        renderFilteredRecordsList();
    }
});
initSettings(() => {
    if (transportTypeSelect && transportTypeSelect.value === "public") {
        handlePublicTransitChange();
    }
});

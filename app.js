import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import {
    getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import {
    getFirestore, collection, addDoc, query, where, orderBy, onSnapshot, doc, updateDoc, deleteDoc, serverTimestamp, getDocs, setDoc, getDoc
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import {
    getStorage, ref, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-storage.js";


const firebaseConfig = {
  apiKey: "AIzaSyB-H_WrTxjXkb1eVTDK-Xa9Bo-JXYl6KSc",
  authDomain: "business-trip-f7328.firebaseapp.com",
  projectId: "business-trip-f7328",
  storageBucket: "business-trip-f7328.firebasestorage.app",
  messagingSenderId: "898958315644",
  appId: "1:898958315644:web:f3b2f8a01661458029b9f9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

let currentUser = null;

let userSettings = {
    hsrKm: 20,
    busKm: 10,
    pricePerKm: 3,
    equipmentCatalog: [],
    defaultDailyAllowance: 400
};

// Helper to get complete transport cost for display/stats
function getCompleteTransportCost(record) {
    let cost = parseFloat(record.transportCost) || 0;
    if (record.transportCostIncludesTickets) {
        return cost;
    }
    // Backward compatibility for old records
    if (record.tickets) {
        if (record.tickets.hsr) {
            cost += parseFloat(record.tickets.hsr.go?.amount) || 0;
            cost += parseFloat(record.tickets.hsr.return?.amount) || 0;
        }
        if (record.tickets.bus) {
            cost += parseFloat(record.tickets.bus.go?.amount) || 0;
            cost += parseFloat(record.tickets.bus.return?.amount) || 0;
        }
    }
    return cost;
}

// Helpers for settlement reconciliation (expected vs actual deposited amount)
function getExpectedAmount(record) {
    if (typeof record.totalAmount === 'number' && !isNaN(record.totalAmount)) {
        return record.totalAmount;
    }
    let receiptSum = 0;
    if (record.receipts) {
        record.receipts.forEach(x => { receiptSum += parseFloat(x.price) || 0; });
    }
    return (parseFloat(record.allowance) || 0) + getCompleteTransportCost(record) + receiptSum;
}

function getActualSettledAmount(record) {
    if (!record.isSettled) return null;
    if (typeof record.settledAmount === 'number' && !isNaN(record.settledAmount)) {
        return record.settledAmount;
    }
    // Backward compatibility: older settled records without settledAmount are treated as matching expected
    return getExpectedAmount(record);
}

function getSettlementDiff(record) {
    if (!record.isSettled) return null;
    return getActualSettledAmount(record) - getExpectedAmount(record);
}

function formatSignedCurrency(amount) {
    const absFormatted = Math.abs(amount).toLocaleString();
    if (amount > 0) return `+$${absFormatted}`;
    if (amount < 0) return `-$${absFormatted}`;
    return '$0';
}

function getDiffColorClass(diff) {
    if (diff < 0) return 'diff-negative';
    if (diff > 0) return 'diff-positive';
    return 'diff-zero';
}

function formatDateInputLocal(dateVal) {
    const d = dateVal ? new Date(dateVal) : new Date();
    const target = isNaN(d.getTime()) ? new Date() : d;
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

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


// Helper: Promise Timeout
const withTimeout = (promise, ms, errorMessage = '操作逾時，請檢查網路狀態') => {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(errorMessage)), ms))
    ]);
};

// Form Elements
const form = document.getElementById('recordForm');
const recordIdInput = document.getElementById('recordId');
const modalTitle = document.getElementById('modalTitle');
const saveRecordBtn = document.getElementById('saveRecordBtn');
const saveSpinner = document.getElementById('saveSpinner');

// New Equipment Variables
const equipmentSummary = document.getElementById('equipmentSummary');
const equipmentNotePreview = document.getElementById('equipmentNotePreview');
const modalEquipmentContent = document.getElementById('equipmentModalContent');
const modalEquipmentTotalQty = document.getElementById('modalEquipmentTotalQty');
const modalEquipmentNote = document.getElementById('modalEquipmentNote');
const confirmEquipmentBtn = document.getElementById('confirmEquipmentBtn');
const equipmentModalEl = document.getElementById('equipmentModal');
let equipmentModalInstance = null;

// Equipment State (In-Memory for Form)
let currentEquipmentList = [];
let currentEquipmentTotalQty = 0;
let currentEquipmentNote = '';
let currentDailyRate = 400; // Track daily rate for the active form


function saveEquipmentSettings() {
    const current = window.firebaseData ? window.firebaseData.currentUser : (typeof currentUser !== 'undefined' ? currentUser : null);
    const storageKey = (current && current.isGuest) ? 'userSettings_guest' : (current ? 'userSettings_' + current.uid : null);
    if (storageKey) {
        localStorage.setItem(storageKey, JSON.stringify(userSettings));
    }
    if (current && !current.isGuest) {
        const { db, doc, setDoc } = window.firebaseData;
        setDoc(doc(db, "userSettings", current.uid), userSettings, { merge: true })
            .catch(error => console.error("Error syncing equipment settings to Firestore:", error));
    }
    initEquipmentUI();
}

function renderEquipmentSettings() {
    const container = document.getElementById('equipmentSettingsContent');
    if (!container) return;
    container.innerHTML = '';

    if (!userSettings.equipmentCatalog) {
        userSettings.equipmentCatalog = [];
    }

    userSettings.equipmentCatalog.forEach((group, groupIndex) => {
        const groupDiv = document.createElement('div');
        groupDiv.className = 'mb-4';

        const headerDiv = document.createElement('div');
        headerDiv.className = 'd-flex justify-content-between align-items-center mb-2 border-bottom pb-1';
        headerDiv.style.borderColor = 'var(--border-color) !important';

        const titleEl = document.createElement('h6');
        titleEl.className = 'fw-bold text-primary mb-0';
        titleEl.textContent = group.name;

        const groupActions = document.createElement('div');

        const addBtn = document.createElement('button');
        addBtn.className = 'btn btn-link text-primary p-0 me-3 text-decoration-none';
        addBtn.innerHTML = '<i class="bi bi-plus"></i> 新增裝備';
        addBtn.onclick = () => {
            const newName = prompt(`在「${group.name}」中新增裝備名稱：`);
            if (!newName) return;
            const trimmedName = newName.trim();
            if (!trimmedName) {
                alert('裝備名稱不能為空。');
                return;
            }
            if (group.items.some(item => item.name === trimmedName)) {
                alert('該裝備名稱已存在於此群組中。');
                return;
            }
            group.items.push({
                id: 'eq_' + Date.now() + '_' + Math.floor(Math.random()*1000),
                name: trimmedName
            });
            saveEquipmentSettings();
            renderEquipmentSettings();
        };

        const renameGroupBtn = document.createElement('button');
        renameGroupBtn.className = 'btn btn-link text-secondary p-0 me-3 text-decoration-none';
        renameGroupBtn.innerHTML = '<i class="bi bi-pencil"></i>';
        renameGroupBtn.onclick = () => {
            const newName = prompt('請輸入新的群組名稱：', group.name);
            if (!newName) return;
            const trimmedName = newName.trim();
            if (!trimmedName) {
                alert('群組名稱不能為空。');
                return;
            }
            if (userSettings.equipmentCatalog.some((g, i) => i !== groupIndex && g.name === trimmedName)) {
                alert('該群組名稱已存在。');
                return;
            }
            group.name = trimmedName;
            saveEquipmentSettings();
            renderEquipmentSettings();
        };

        const delGroupBtn = document.createElement('button');
        delGroupBtn.className = 'btn btn-link text-danger p-0 text-decoration-none';
        delGroupBtn.innerHTML = '<i class="bi bi-trash"></i>';
        delGroupBtn.onclick = () => {
            if (confirm(`確定要刪除群組「${group.name}」及其中所有裝備嗎？`)) {
                userSettings.equipmentCatalog.splice(groupIndex, 1);
                saveEquipmentSettings();
                renderEquipmentSettings();
            }
        };

        groupActions.appendChild(addBtn);
        groupActions.appendChild(renameGroupBtn);
        groupActions.appendChild(delGroupBtn);

        headerDiv.appendChild(titleEl);
        headerDiv.appendChild(groupActions);
        groupDiv.appendChild(headerDiv);

        const listContainer = document.createElement('div');
        listContainer.className = 'd-flex flex-column gap-2';

        group.items.forEach((item, itemIndex) => {
            const itemRow = document.createElement('div');
            itemRow.className = 'd-flex justify-content-between align-items-center bg-custom-light rounded-3 px-3 py-2';

            const itemNameEl = document.createElement('span');
            itemNameEl.className = 'fw-bold text-main-custom';
            itemNameEl.textContent = item.name;

            const itemActions = document.createElement('div');

            const renameItemBtn = document.createElement('button');
            renameItemBtn.className = 'btn btn-link text-secondary p-0 me-3 text-decoration-none';
            renameItemBtn.innerHTML = '<i class="bi bi-pencil"></i>';
            renameItemBtn.onclick = () => {
                const newName = prompt('請輸入新的裝備名稱：', item.name);
                if (!newName) return;
                const trimmedName = newName.trim();
                if (!trimmedName) {
                    alert('裝備名稱不能為空。');
                    return;
                }
                if (group.items.some((i, idx) => idx !== itemIndex && i.name === trimmedName)) {
                    alert('該裝備名稱已存在於此群組中。');
                    return;
                }
                item.name = trimmedName;
                saveEquipmentSettings();
                renderEquipmentSettings();
            };

            const delItemBtn = document.createElement('button');
            delItemBtn.className = 'btn btn-link text-danger p-0 text-decoration-none';
            delItemBtn.innerHTML = '<i class="bi bi-trash"></i>';
            delItemBtn.onclick = () => {
                if (confirm(`確定要刪除裝備「${item.name}」嗎？`)) {
                    group.items.splice(itemIndex, 1);
                    saveEquipmentSettings();
                    renderEquipmentSettings();
                }
            };

            itemActions.appendChild(renameItemBtn);
            itemActions.appendChild(delItemBtn);

            itemRow.appendChild(itemNameEl);
            itemRow.appendChild(itemActions);
            listContainer.appendChild(itemRow);
        });

        if (group.items.length === 0) {
            const emptyText = document.createElement('div');
            emptyText.className = 'text-muted small px-2';
            emptyText.textContent = '尚無裝備';
            listContainer.appendChild(emptyText);
        }

        groupDiv.appendChild(listContainer);
        container.appendChild(groupDiv);
    });

    if (userSettings.equipmentCatalog.length === 0) {
        container.innerHTML = '<div class="text-center text-muted my-4">尚無任何裝備群組，請點擊右上方「新增群組」</div>';
    }
}

const btnAddEquipmentGroup = document.getElementById('btnAddEquipmentGroup');
if (btnAddEquipmentGroup) {
    btnAddEquipmentGroup.addEventListener('click', () => {
        const newName = prompt('請輸入新群組名稱：');
        if (!newName) return;
        const trimmedName = newName.trim();
        if (!trimmedName) {
            alert('群組名稱不能為空。');
            return;
        }
        if (!userSettings.equipmentCatalog) {
            userSettings.equipmentCatalog = [];
        }
        if (userSettings.equipmentCatalog.some(g => g.name === trimmedName)) {
            alert('該群組名稱已存在。');
            return;
        }
        userSettings.equipmentCatalog.push({
            id: 'group_' + Date.now() + '_' + Math.floor(Math.random()*1000),
            name: trimmedName,
            items: []
        });
        saveEquipmentSettings();
        renderEquipmentSettings();
    });
}

function initEquipmentUI() {
    if (!modalEquipmentContent) return;
    if (!equipmentModalInstance && equipmentModalEl) {
        equipmentModalInstance = bootstrap.Modal.getInstance(equipmentModalEl) || new bootstrap.Modal(equipmentModalEl);
    }
    modalEquipmentContent.innerHTML = '';

    const catalog = userSettings.equipmentCatalog || [];
    const knownEquipmentNames = new Set();

    if (catalog.length === 0) {
        modalEquipmentContent.innerHTML = '<div class="text-center text-muted my-4">尚未設定裝備，請至右上角『驗證裝備設定』新增</div>';
    }

    catalog.forEach(group => {
        const catContainer = document.createElement('div');
        catContainer.className = 'mb-4';

        const catTitle = document.createElement('h6');
        catTitle.className = 'fw-bold text-primary mb-2 border-bottom pb-1';
        catTitle.style.borderColor = 'var(--border-color) !important';
        catTitle.textContent = group.name;
        catContainer.appendChild(catTitle);

        const listContainer = document.createElement('div');
        listContainer.className = 'd-flex flex-column gap-2';

        group.items.forEach(item => {
            knownEquipmentNames.add(item.name);
            const row = document.createElement('div');
            row.className = 'd-flex justify-content-between align-items-center bg-custom-light rounded-3 px-3 py-2';

            const label = document.createElement('span');
            label.className = 'fw-bold text-main-custom small';
            label.textContent = item.name;

            const input = document.createElement('input');
            input.type = 'number';
            input.className = 'ios-input equipment-modal-qty-input border-0 bg-transparent text-end p-0 fw-bold w-25';
            input.value = '';
            input.min = '0';
            input.step = '1';
            input.placeholder = '0';
            input.dataset.name = item.name;

            input.addEventListener('input', calculateModalEquipmentTotal);

            row.appendChild(label);
            row.appendChild(input);
            listContainer.appendChild(row);
        });

        if (group.items.length === 0) {
            const emptyText = document.createElement('div');
            emptyText.className = 'text-muted small px-2';
            emptyText.textContent = '無裝備';
            listContainer.appendChild(emptyText);
        }

        catContainer.appendChild(listContainer);
        modalEquipmentContent.appendChild(catContainer);
    });

    // Handle removed items from old records
    const removedItems = currentEquipmentList.filter(eq => !knownEquipmentNames.has(eq.name) && eq.qty > 0);

    if (removedItems.length > 0) {
        const catContainer = document.createElement('div');
        catContainer.className = 'mb-4';

        const catTitle = document.createElement('h6');
        catTitle.className = 'fw-bold text-danger mb-2 border-bottom pb-1';
        catTitle.style.borderColor = 'var(--border-color) !important';
        catTitle.textContent = '其他／已移除裝備';
        catContainer.appendChild(catTitle);

        const listContainer = document.createElement('div');
        listContainer.className = 'd-flex flex-column gap-2';

        removedItems.forEach(eq => {
            const row = document.createElement('div');
            row.className = 'd-flex justify-content-between align-items-center bg-custom-light rounded-3 px-3 py-2 opacity-75';

            const label = document.createElement('span');
            label.className = 'fw-bold text-danger small';
            label.textContent = eq.name;

            const input = document.createElement('input');
            input.type = 'number';
            input.className = 'ios-input equipment-modal-qty-input border-0 bg-transparent text-end p-0 fw-bold w-25 text-danger';
            input.value = eq.qty;
            input.min = '0';
            input.step = '1';
            input.placeholder = '0';
            input.dataset.name = eq.name;

            input.addEventListener('input', calculateModalEquipmentTotal);

            row.appendChild(label);
            row.appendChild(input);
            listContainer.appendChild(row);
        });

        catContainer.appendChild(listContainer);
        modalEquipmentContent.appendChild(catContainer);
    }
}

function calculateModalEquipmentTotal() {
    if (!modalEquipmentContent) return;
    let total = 0;
    const inputs = modalEquipmentContent.querySelectorAll('.equipment-modal-qty-input');
    inputs.forEach(input => {
        const val = parseInt(input.value) || 0;
        if (val > 0) total += val;
    });
    modalEquipmentTotalQty.textContent = total;
}

function updateEquipmentSummaryUI() {
    if (currentEquipmentTotalQty === 0) {
        equipmentSummary.textContent = '未選擇';
        equipmentNotePreview.style.display = 'none';
    } else {
        const displayList = currentEquipmentList.slice(0, 3).map(eq => `${eq.name}×${eq.qty}`);
        let summaryText = displayList.join('、');
        if (currentEquipmentList.length > 3) {
            summaryText += '...';
        }
        summaryText += `（共 ${currentEquipmentTotalQty} 門）`;
        equipmentSummary.textContent = summaryText;

        if (currentEquipmentNote) {
            equipmentNotePreview.textContent = currentEquipmentNote;
            equipmentNotePreview.style.display = 'block';
        } else {
            equipmentNotePreview.style.display = 'none';
        }
    }
}

// When confirm button is clicked in modal
if (confirmEquipmentBtn) {
    confirmEquipmentBtn.addEventListener('click', () => {
        currentEquipmentList = [];
        currentEquipmentTotalQty = 0;

        const inputs = modalEquipmentContent.querySelectorAll('.equipment-modal-qty-input');
        inputs.forEach(input => {
            const qty = parseInt(input.value) || 0;
            if (qty > 0) {
                currentEquipmentList.push({ name: input.dataset.name, qty: qty });
                currentEquipmentTotalQty += qty;
            }
        });

        currentEquipmentNote = modalEquipmentNote.value.trim();
        updateEquipmentSummaryUI();
        const equipmentModalEl = document.getElementById('equipmentModal');
        const equipmentModal = bootstrap.Modal.getInstance(equipmentModalEl) || new bootstrap.Modal(equipmentModalEl);
        equipmentModal.hide();
    });
}

// When modal is opened, restore values from current state
if (equipmentModalEl) {
    document.getElementById('openEquipmentModalBtn').addEventListener('click', () => {
        const equipmentModal = bootstrap.Modal.getInstance(equipmentModalEl) || new bootstrap.Modal(equipmentModalEl);
        equipmentModal.show();
    });

    equipmentModalEl.addEventListener('show.bs.modal', () => {
        const inputs = modalEquipmentContent.querySelectorAll('.equipment-modal-qty-input');
        inputs.forEach(input => input.value = '');

        currentEquipmentList.forEach(eq => {
            const input = modalEquipmentContent.querySelector(`.equipment-modal-qty-input[data-name="${eq.name}"]`);
            if (input) input.value = eq.qty;
        });

        modalEquipmentNote.value = currentEquipmentNote;
        calculateModalEquipmentTotal();
    });
}


initEquipmentUI();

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
let currentRecords = [];

// --- Auth & Setup ---

const handleLogin = async () => {
    try {
        const provider = new GoogleAuthProvider();
        await signInWithPopup(auth, provider);
    } catch (error) {
        alert("登入失敗：" + error.message);
    }
};

const handleLogout = async () => {
    if (currentUser && currentUser.isGuest) {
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

    currentUser = { uid: 'guest_user', isGuest: true };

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
        currentUser,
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
    if (currentUser && currentUser.isGuest) return;

    if (appLoading) appLoading.style.display = 'none';
    if (user) {
        currentUser = user;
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
            db, storage, collection, addDoc, query, where, orderBy, onSnapshot, doc, updateDoc, deleteDoc, serverTimestamp, ref, uploadBytes, getDownloadURL, getDocs, deleteObject, setDoc, getDoc, currentUser
        };

        window.dispatchEvent(new Event('authReady'));
    } else {
        currentUser = null;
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


// Renders the continuous capsule backgrounds behind the dates.
function updateCalendarRecords(date) {
    if (!currentRecords) return;

    const allDayWrappers = document.querySelectorAll('.calendar-day-wrapper');
    if (allDayWrappers.length === 0) return;

    // First, clear old highlights if any
    document.querySelectorAll('.trip-highlight').forEach(el => el.remove());

    // Generate date map from wrappers
    const cellMap = {};
    allDayWrappers.forEach(wrapper => {
        if (wrapper.dataset.date) {
            cellMap[wrapper.dataset.date] = wrapper;
        }
    });

    currentRecords.forEach(record => {
        if (!record.startTime || !record.endTime) return;

        // Convert to YYYY-MM-DD
        const startStr = record.startTime.split('T')[0];
        const endStr = record.endTime.split('T')[0];

        const startDate = new Date(startStr);
        const endDate = new Date(endStr);

        // Make sure it doesn't cross if it's identical
        const isSingleDay = startStr === endStr;

        // Iterate through all days in this trip's range
        for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            const dateKey = `${y}-${m}-${day}`;

            const wrapper = cellMap[dateKey];
            if (wrapper) {
                const highlight = document.createElement('div');
                highlight.className = 'trip-highlight';

                if (record.isSettled) {
                    highlight.classList.add('settled');
                } else {
                    highlight.classList.add('unsettled');
                }

                if (isSingleDay) {
                    highlight.classList.add('single');
                } else if (dateKey === startStr) {
                    highlight.classList.add('start');
                } else if (dateKey === endStr) {
                    highlight.classList.add('end');
                } else {
                    highlight.classList.add('mid');
                }

                wrapper.appendChild(highlight);
            }
        }
    });

    // After setting the background capsules, we also update the details list (Step 5)
    renderCalendarList();
}


// --- Form Dynamic Logic ---

const btnSetDailyRate = document.getElementById('btnSetDailyRate');
const dailyRateInput = document.getElementById('dailyRateInput');
const saveDailyRateBtn = document.getElementById('saveDailyRateBtn');
let dailyRateModalInstance = null;

if (btnSetDailyRate) {
    btnSetDailyRate.addEventListener('click', () => {
        dailyRateInput.value = currentDailyRate;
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
            currentDailyRate = val;
            // Clear manual override since they are explicitly setting the rate
            delete allowanceInput.dataset.manualOverride;
            calculateAllowance();
            if (dailyRateModalInstance) dailyRateModalInstance.hide();
        } else {
            alert('請輸入有效的金額');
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
            const defaultAllowance = currentDailyRate;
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
        timeCalcHint.innerHTML = `<span class="badge bg-primary">系統試算</span> 每日 $${currentDailyRate}｜共 ${daysCount} 天｜雜費小計 $${totalAllowance}`;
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
    const price = userSettings.pricePerKm || 3;
    const hsrKm = userSettings.hsrKm || 0;
    const busKm = userSettings.busKm || 0;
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
            currentEquipmentList = [];
            currentEquipmentTotalQty = 0;
            currentEquipmentNote = '';
            updateEquipmentSummaryUI();

            // Set default daily rate for new records
            currentDailyRate = userSettings.defaultDailyAllowance || 400;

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
        alert('請選擇高鐵或客運');
        return;
    }

    // Explicit auth check: must be a guest, or a logged in google user
    if (!currentUser || (!currentUser.isGuest && !currentUser.uid)) {
        alert('尚未登入，請先使用 Google 登入後再儲存！');
        return;
    }

    if (!window.firebaseData) {
        alert('系統尚未就緒，請重新整理後再試');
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

        let equipmentList = currentEquipmentList;
        let equipmentTotalQty = currentEquipmentTotalQty;
        const equipmentNote = currentEquipmentNote;

        const recordData = {
            userId: currentUser.uid,
            tripName,
            location,
            visitingUnit,
            startTime: startVal,
            endTime: endVal,
            allowance: allowanceVal,
            dailyAllowanceRate: currentDailyRate,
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

        alert(errorMsg);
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
        currentRecords = [];
        let unsettledTotal = 0;

        snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const record = { id: docSnap.id, ...data };
            currentRecords.push(record);

            if (!record.isSettled) unsettledTotal += record.totalAmount;
        });

        // Use the new render function to apply active filters/search queries
        if (typeof renderFilteredRecordsList === 'function') {
            renderFilteredRecordsList();
        } else {
            currentRecords.forEach(r => renderRecordCard(r));
        }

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

        await cleanupOldImages(currentRecords);
    });
});

const escapeHtml = (unsafe) => (unsafe || '').toString().replace(/[&<"'>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

    col.innerHTML = `
        <div class="${cardClass}">
            <div class="card-body">
                <div class="d-flex justify-content-between align-items-start mb-2">
                    <h5 class="card-title fw-bold m-0 text-truncate text-main-custom">${escapeHtml(record.tripName)}</h5>
                    ${statusHtml}
                </div>
                <div class="small text-primary mb-2"><i class="bi bi-geo-alt-fill me-1"></i>${escapeHtml(record.location)} ${record.visitingUnit ? '('+escapeHtml(record.visitingUnit)+')' : ''}</div>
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
    const record = currentRecords.find(r => r.id === docId);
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
        alert("請選擇入帳日期");
        return;
    }

    const settleAmountStr = document.getElementById('settleAmountInput').value;
    const settleAmount = parseFloat(settleAmountStr);
    if (isNaN(settleAmount) || settleAmount < 0) {
        alert("請輸入實際入帳金額");
        return;
    }

    if (!window.firebaseData) {
        alert('系統尚未就緒，請重新整理後再試');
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

        const record = currentRecords.find(r => r.id === pendingSettleDocId);
        if (record) {
            const actionType = pendingSettleMode === 'edit-settle' ? 'update_settle' : 'settle';
            logAction(actionType, record.tripName, {
                settledDate: settleDateStr.replace(/-/g, '/'),
                settledAmount: settleAmount,
                expectedAmount: getExpectedAmount(record)
            });
        }

        settleDateModal.hide();

    } catch (error) {
        console.error("Settle error:", error);
        alert("更新狀態失敗：" + error.message);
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

                const record = currentRecords.find(r => r.id === docId);
                if (record) {
                    logAction('unsettle', record.tripName);
                }
            } catch (error) {
                alert("更新狀態失敗：" + error.message);
                settleBtn.disabled = false;
            }
        }
        return;
    }

    const editBtn = e.target.closest('.edit-record-btn');
    if (editBtn) {
        const id = editBtn.dataset.id;
        const record = currentRecords.find(r => r.id === id);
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
    } catch (error) {
        alert("刪除失敗：" + error.message);
        btn.disabled = false;
        spinner.classList.add('d-none');
    }
});


const openEditModal = (record) => {
    recordIdInput.value = record.id;
    modalTitle.textContent = '編輯紀錄';

    // Set daily rate for this record (fallback to global setting, then 400)
    currentDailyRate = record.dailyAllowanceRate || userSettings.defaultDailyAllowance || 400;

    document.getElementById('tripName').value = record.tripName || '';
    document.getElementById('location').value = record.location || '';
    document.getElementById('visitingUnit').value = record.visitingUnit || '';
    startTimeInput.value = record.startTime || '';
    endTimeInput.value = record.endTime || '';
    document.getElementById('leader').value = record.leader || '';

    // Reset and populate equipment
    currentEquipmentList = Array.isArray(record.equipmentList) ? record.equipmentList : [];
    currentEquipmentTotalQty = record.equipmentTotalQty || 0;
    currentEquipmentNote = record.equipmentNote || '';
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


// --- Calendar Logic ---
const calendarRecordsContainer = document.getElementById('calendarRecordsContainer');
const selectedDateTitle = document.getElementById('selectedDateTitle');
let selectedDateStr = new Date().toISOString().slice(0,10); // Default to today

const renderCalendarList = () => {
    calendarRecordsContainer.innerHTML = '';
    const dateObj = new Date(selectedDateStr);

    // Check if the selected date falls between any record's start and end times
    const filteredRecords = currentRecords.filter(r => {
        const rStartStr = r.startTime.slice(0, 10);
        let rEndStr = r.endTime.slice(0, 10);
        return selectedDateStr >= rStartStr && selectedDateStr <= rEndStr;
    });

    if (filteredRecords.length === 0) {
        calendarRecordsContainer.innerHTML = '<div class="col-12 text-center text-muted py-4 small">本日無出差紀錄</div>';
    } else {
        filteredRecords.forEach(r => renderRecordCard(r, calendarRecordsContainer));
    }
};


// --- CSV Export Logic ---
exportBtn.addEventListener('click', () => {
    if (!currentRecords || currentRecords.length === 0) return alert('沒有可匯出的紀錄。');

    const headers = ['出差名稱', '地點', '拜訪單位', '帶隊官', '同行', '開始時間', '結束時間', '雜費', '交通方式', '駕駛', '里程數', '交通費', '發票總計', '應入帳金額', '實際入帳金額', '金額落差', '狀態', '入帳日期', '驗證裝備', '裝備備註'];

    const rows = currentRecords.map(r => {
        const typeMap = { 'car': '自行開車', 'motorcycle': '自行騎車', 'public': '大眾/其他' };
        let receiptTotal = 0;
        if (r.receipts) r.receipts.forEach(x => receiptTotal += x.price);

        let equipmentStr = '';
        if (r.equipmentList && r.equipmentTotalQty > 0) {
            const displayList = r.equipmentList.map(eq => `${eq.name}×${eq.qty}`);
            equipmentStr = `${displayList.join('、')}（共 ${r.equipmentTotalQty} 門）`;
        }

        let equipmentNoteStr = r.equipmentNote || '';
        const expectedAmt = getExpectedAmount(r);
        const actualAmt = r.isSettled ? getActualSettledAmount(r) : '';
        const diffAmt = r.isSettled ? getSettlementDiff(r) : '';
        let settledDateStr = '';
        if (r.isSettled && r.settledAt) {
            const d = new Date(r.settledAt);
            if (!isNaN(d.getTime())) {
                settledDateStr = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
            }
        }

        const row = [
            `"${(r.tripName || '').replace(/"/g, '""')}"`,
            `"${(r.location || '').replace(/"/g, '""')}"`,
            `"${(r.visitingUnit || '').replace(/"/g, '""')}"`,
            `"${(r.leader || '').replace(/"/g, '""')}"`,
            `"${(Array.isArray(r.companions) ? r.companions.join(', ') : (r.companions || '')).replace(/"/g, '""')}"`,
            r.startTime.replace('T', ' '),
            r.endTime.replace('T', ' '),
            r.allowance || 0,
            typeMap[r.transportType] || '',
            r.driver === 'self' ? '自己' : r.driver || '',
            r.mileage !== null ? r.mileage : '',
            getCompleteTransportCost(r),
            receiptTotal,
            expectedAmt,
            actualAmt,
            diffAmt,
            r.isSettled ? '已入帳' : '未入帳',
            settledDateStr,
            `"${equipmentStr.replace(/"/g, '""')}"`,
            `"${equipmentNoteStr.replace(/"/g, '""')}"`
        ];
        return row.join(',');
    });

    const csvContent = headers.join(',') + '\n' + rows.join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `差旅費紀錄_${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
});

// --- Custom Vanilla JS Calendar Logic ---
let currentDate = new Date();
let selectedDate = new Date();

function renderCustomCalendar() {
    const calendarContainer = document.getElementById('calendar');
    if (!calendarContainer) return;

    calendarContainer.innerHTML = '';
    calendarContainer.className = 'custom-calendar text-main-custom';

    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    // Header
    const header = document.createElement('div');
    header.className = 'calendar-header';

    const prevBtn = document.createElement('button');
    prevBtn.innerHTML = '<i class="bi bi-chevron-left"></i>';
    prevBtn.onclick = () => {
        currentDate.setMonth(month - 1);
        renderCustomCalendar();
    };

    const nextBtn = document.createElement('button');
    nextBtn.innerHTML = '<i class="bi bi-chevron-right"></i>';
    nextBtn.onclick = () => {
        currentDate.setMonth(month + 1);
        renderCustomCalendar();
    };

    const title = document.createElement('h5');
    title.textContent = `${year}年 ${month + 1}月`;

    header.appendChild(prevBtn);
    header.appendChild(title);
    header.appendChild(nextBtn);
    calendarContainer.appendChild(header);

    // Weekdays
    const weekdays = document.createElement('div');
    weekdays.className = 'calendar-weekdays';
    const days = ['日', '一', '二', '三', '四', '五', '六'];
    days.forEach(day => {
        const div = document.createElement('div');
        div.textContent = day;
        weekdays.appendChild(div);
    });
    calendarContainer.appendChild(weekdays);

    // Grid
    const grid = document.createElement('div');
    grid.className = 'calendar-grid';

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const prevLastDay = new Date(year, month, 0);

    const startDayIndex = firstDay.getDay(); // 0 (Sun) to 6 (Sat)

    // Previous month's days
    for (let i = startDayIndex - 1; i >= 0; i--) {
        const dayDiv = createCalendarDay(year, month - 1, prevLastDay.getDate() - i, true);
        grid.appendChild(dayDiv);
    }

    // Current month's days
    for (let i = 1; i <= lastDay.getDate(); i++) {
        const dayDiv = createCalendarDay(year, month, i, false);
        grid.appendChild(dayDiv);
    }

    // Next month's days (to fill 42 cells)
    const totalCells = grid.children.length;
    for (let i = 1; i <= (42 - totalCells); i++) {
        const dayDiv = createCalendarDay(year, month + 1, i, true);
        grid.appendChild(dayDiv);
    }

    calendarContainer.appendChild(grid);

    // After rendering calendar, also render continuous trips (Step 4)
    // and trigger update for selected date
    updateCalendarRecords(selectedDate);
}

function createCalendarDay(year, month, day, isOtherMonth) {
    const dateObj = new Date(year, month, day);
    const wrapper = document.createElement('div');
    wrapper.className = 'calendar-day-wrapper';

    // Store exact date as yyyy-mm-dd for easy comparison later
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    wrapper.dataset.date = `${y}-${m}-${d}`;

    const cell = document.createElement('div');
    cell.className = 'calendar-cell';
    cell.textContent = day;

    if (isOtherMonth) {
        cell.classList.add('other-month');
    }

    const today = new Date();
    if (dateObj.getDate() === today.getDate() &&
        dateObj.getMonth() === today.getMonth() &&
        dateObj.getFullYear() === today.getFullYear()) {
        cell.classList.add('today');
    }

    if (dateObj.getDate() === selectedDate.getDate() &&
        dateObj.getMonth() === selectedDate.getMonth() &&
        dateObj.getFullYear() === selectedDate.getFullYear()) {
        cell.classList.add('selected');
    }

    cell.onclick = () => {
        selectedDate = new Date(dateObj);

        // Sync the globally used selectedDateStr
        const y = selectedDate.getFullYear();
        const m = String(selectedDate.getMonth() + 1).padStart(2, '0');
        const d = String(selectedDate.getDate()).padStart(2, '0');
        selectedDateStr = `${y}-${m}-${d}`;

        // Update the display title
        if (selectedDateTitle) {
            const isToday = y === new Date().getFullYear() &&
                            selectedDate.getMonth() === new Date().getMonth() &&
                            selectedDate.getDate() === new Date().getDate();
            selectedDateTitle.textContent = isToday ? '今天' : `${m}月${d}日`;
        }

        renderCustomCalendar(); // Re-render to update selected state and details
    };

    wrapper.appendChild(cell);
    return wrapper;
}

// --- Global Audit Log Logic ---
let auditLogs = [];

const logAction = async (actionType, tripName, details = null) => {
    const { db, collection, addDoc, serverTimestamp, currentUser } = window.firebaseData;
    if (!currentUser || !db) return;

    try {
        const logData = {
            userId: currentUser.uid,
            actionType,
            tripName: tripName || '未命名行程',
            createdAt: serverTimestamp ? serverTimestamp() : new Date().toISOString()
        };
        if (details) {
            logData.details = details;
        }

        if (db === 'mock_db') {
            // Guest mode: save to local storage
            const raw = localStorage.getItem('guest_audit_logs');
            const logs = raw ? JSON.parse(raw) : [];
            const newLog = { ...logData, id: Date.now().toString(), createdAt: new Date().toISOString() };
            logs.unshift(newLog);
            localStorage.setItem('guest_audit_logs', JSON.stringify(logs));
            // Trigger log render if currently in audit view
            fetchAndRenderAuditLogs();
        } else {
            // Real Firebase
            await addDoc(collection(db, 'auditLogs'), logData);
        }
    } catch (e) {
        console.error("Failed to log action:", e);
        // Do not alert on every small log error to prevent annoying users, but log strictly
    }
};

const fetchAndRenderAuditLogs = async () => {
    const { db, collection, query, where, orderBy, getDocs, doc, deleteDoc, currentUser } = window.firebaseData;
    if (!currentUser || !db) return;

    const container = document.getElementById('auditLogsContainer');
    if (!container) return;

    container.innerHTML = '<div class="col-12 text-center text-muted py-4 small"><div class="spinner-border spinner-border-sm text-primary me-2"></div>載入中...</div>';

    try {
        let fetchedLogs = [];
        const cutoffTime = Date.now() - (3 * 24 * 60 * 60 * 1000); // 72 hours ago

        if (db === 'mock_db') {
            const raw = localStorage.getItem('guest_audit_logs');
            let allLogs = raw ? JSON.parse(raw) : [];

            // Filter logs strictly within 3 days
            fetchedLogs = allLogs.filter(log => {
                const logTime = new Date(log.createdAt).getTime();
                return logTime >= cutoffTime;
            });

            // If we removed anything, update local storage
            if (fetchedLogs.length !== allLogs.length) {
                localStorage.setItem('guest_audit_logs', JSON.stringify(fetchedLogs));
            }
        } else {
            // Note: This requires a composite index in Firestore on 'userId' ASC and 'createdAt' DESC.
            const q = query(
                collection(db, 'auditLogs'),
                where('userId', '==', currentUser.uid),
                orderBy('createdAt', 'desc')
            );
            const snapshot = await getDocs(q);

            // Use Promise.all to handle deletions asynchronously without blocking the render
            const deletePromises = [];

            snapshot.forEach(docSnap => {
                const data = docSnap.data();
                // Handle both Firestore Timestamps and ISO strings
                let logTime = 0;
                if (data.createdAt && data.createdAt.toDate) {
                    logTime = data.createdAt.toDate().getTime();
                } else if (data.createdAt) {
                    logTime = new Date(data.createdAt).getTime();
                }

                if (logTime >= cutoffTime) {
                    fetchedLogs.push({ id: docSnap.id, ...data });
                } else {
                    // Log is too old, delete it from Firestore
                    deletePromises.push(deleteDoc(doc(db, 'auditLogs', docSnap.id)).catch(e => console.error("Error deleting old audit log", e)));
                }
            });

            // Execute deletions in background
            if (deletePromises.length > 0) {
                Promise.all(deletePromises);
            }
        }

        auditLogs = fetchedLogs;
        renderAuditLogs();

    } catch (error) {
        container.innerHTML = `<div class="col-12 text-center text-danger py-4 small">讀取紀錄失敗<br><span class="text-muted mt-2 d-block" style="font-size:0.7rem;">(若為「需建立索引」錯誤，請至 Firebase Console 設定 Composite Index)</span></div>`;
        console.error("Fetch audit logs error:", error);
    }
};

const renderAuditLogs = () => {
    const container = document.getElementById('auditLogsContainer');
    if (!container) return;

    if (auditLogs.length === 0) {
        container.innerHTML = '<div class="col-12 text-center py-5"><i class="bi bi-clock-history text-muted mb-3 d-block" style="font-size: 4rem; opacity: 0.5;"></i><h5 class="fw-bold text-main-custom">目前無任何編輯紀錄</h5><p class="text-muted small mb-4">當您新增、修改或刪除任務時，系統會自動將操作日誌紀錄於此。</p></div>';
        return;
    }

    let html = '';

    auditLogs.forEach(log => {
        let actionStr = '';
        let iconHtml = '';
        let colorClass = '';

        switch (log.actionType) {
            case 'create':
                actionStr = '新增了行程';
                iconHtml = '<i class="bi bi-plus-circle text-primary"></i>';
                colorClass = 'text-primary';
                break;
            case 'update':
                actionStr = '修改了行程';
                iconHtml = '<i class="bi bi-pencil-square text-info"></i>';
                colorClass = 'text-info';
                break;
            case 'delete':
                actionStr = '刪除了行程';
                iconHtml = '<i class="bi bi-trash text-danger"></i>';
                colorClass = 'text-danger';
                break;
            case 'settle':
                actionStr = '標記為已入帳';
                if (log.details) {
                    const parts = [];
                    if (log.details.settledDate) parts.push(`入帳日期 ${log.details.settledDate}`);
                    if (typeof log.details.settledAmount === 'number') parts.push(`實際入帳 $${log.details.settledAmount.toLocaleString()}`);
                    if (parts.length > 0) actionStr += ` (${parts.join('，')})`;
                }
                iconHtml = '<i class="bi bi-check-circle-fill text-success"></i>';
                colorClass = 'text-success';
                break;
            case 'update_settle':
                actionStr = '修改實際入帳資訊';
                if (log.details) {
                    const parts = [];
                    if (log.details.settledDate) parts.push(`入帳日期 ${log.details.settledDate}`);
                    if (typeof log.details.settledAmount === 'number') parts.push(`實際入帳 $${log.details.settledAmount.toLocaleString()}`);
                    if (parts.length > 0) actionStr += ` (${parts.join('，')})`;
                }
                iconHtml = '<i class="bi bi-cash-coin text-success"></i>';
                colorClass = 'text-success';
                break;
            case 'unsettle':
                actionStr = '復原為未入帳';
                iconHtml = '<i class="bi bi-arrow-counterclockwise text-secondary"></i>';
                colorClass = 'text-secondary';
                break;
            default:
                actionStr = '操作了行程';
                iconHtml = '<i class="bi bi-activity text-muted"></i>';
                colorClass = 'text-muted';
        }

        // Format Date
        let dateStr = '';
        if (log.createdAt && log.createdAt.toDate) {
            // Firestore Timestamp
            dateStr = log.createdAt.toDate().toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        } else if (log.createdAt) {
            // ISO String
            const d = new Date(log.createdAt);
            dateStr = d.toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        }

        html += `
        <div class="col-12">
            <div class="card record-card bg-custom-card text-main-custom p-3 d-flex flex-row align-items-center">
                <div class="me-3 fs-3">
                    ${iconHtml}
                </div>
                <div class="flex-grow-1">
                    <div class="fw-bold mb-1">
                        <span class="${colorClass}">${actionStr}</span>：${escapeHtml(log.tripName)}
                    </div>
                    <div class="small text-muted">${dateStr}</div>
                </div>
            </div>
        </div>`;
    });

    container.innerHTML = html;
};

// --- Stats & Calculations Logic ---
let currentStatsFilter = 'all';

const calculateAndRenderStats = () => {
    if (!currentRecords) return;

    const startFilter = document.getElementById('statsStartDate').value;
    const endFilter = document.getElementById('statsEndDate').value;

    let filteredRecords = [...currentRecords];

    if (startFilter || endFilter) {
        filteredRecords = filteredRecords.filter(r => {
            const tripDate = r.startTime.split('T')[0];
            let pass = true;
            if (startFilter && tripDate < startFilter) pass = false;
            if (endFilter && tripDate > endFilter) pass = false;
            return pass;
        });
    }

    // Sort newest first by trip startTime
    filteredRecords.sort((a, b) => new Date(b.startTime) - new Date(a.startTime));

    let totalDays = 0;
    let totalAllowance = 0;
    let totalAccommodation = 0;
    let totalTransport = 0;
    let totalOther = 0;
    let grandTotal = 0;

    // Reconciliation counters (only settled records count toward discrepancy totals)
    let settledCount = 0;
    let settledExpectedTotal = 0;
    let settledActualTotal = 0;
    let discrepancyCount = 0;
    let underpaidTotal = 0;
    let overpaidTotal = 0;
    let unsettledCount = 0;
    let unsettledExpectedTotal = 0;

    let breakdownHtml = '';
    let renderedBreakdownCount = 0;

    filteredRecords.forEach(record => {
        // Calculate Days
        let days = 1;
        if (record.startTime && record.endTime) {
            const msStart = new Date(record.startTime).getTime();
            const msEnd = new Date(record.endTime).getTime();
            if (msEnd > msStart) {
                days = Math.max(1, Math.ceil((msEnd - msStart) / (1000 * 60 * 60 * 24)));
            }
        }
        totalDays += days;

        // Add to main buckets
        const allowance = record.allowance || 0;
        totalAllowance += allowance;

        let transport = getCompleteTransportCost(record);
        let accommodation = 0;
        let other = 0;

        // Process Receipts
        let receiptBreakdownHtml = '';
        if (record.receipts && record.receipts.length > 0) {
            record.receipts.forEach(receipt => {
                const name = receipt.name.toLowerCase();
                const price = receipt.price || 0;

                // Categorization Rules
                if (/住宿|飯店|旅館|民宿|hotel|motel|inn/i.test(name)) {
                    accommodation += price;
                } else if (/車票|高鐵|台鐵|火車|客運|捷運|計程車|機票|taxi|ticket/i.test(name)) {
                    transport += price;
                } else {
                    other += price;
                }

                receiptBreakdownHtml += `
                    <div class="d-flex justify-content-between text-muted small ms-3 mb-1 border-start ps-2 border-primary">
                        <span><i class="bi bi-receipt me-1"></i>${escapeHtml(receipt.name)}</span>
                        <span>$${price.toLocaleString()}</span>
                    </div>
                `;
            });
        }

        totalAccommodation += accommodation;
        totalTransport += transport;
        totalOther += other;

        const expectedAmount = getExpectedAmount(record);
        const actualAmount = getActualSettledAmount(record);
        const diffAmount = getSettlementDiff(record);
        grandTotal += expectedAmount;

        if (record.isSettled) {
            settledCount += 1;
            settledExpectedTotal += expectedAmount;
            settledActualTotal += actualAmount;
            if (diffAmount !== 0) {
                discrepancyCount += 1;
                if (diffAmount < 0) underpaidTotal += diffAmount;
                if (diffAmount > 0) overpaidTotal += diffAmount;
            }
        } else {
            unsettledCount += 1;
            unsettledExpectedTotal += expectedAmount;
        }

        // Apply breakdown list filter
        if (currentStatsFilter === 'settled' && !record.isSettled) return;
        if (currentStatsFilter === 'unsettled' && record.isSettled) return;
        if (currentStatsFilter === 'discrepancy' && (!record.isSettled || diffAmount === 0)) return;

        renderedBreakdownCount += 1;

        // Status & discrepancy badge
        let headerBadgeHtml = '';
        if (record.isSettled) {
            if (diffAmount < 0) {
                headerBadgeHtml = `<span class="badge bg-danger rounded-pill">少入帳 ${formatSignedCurrency(diffAmount)}</span>`;
            } else if (diffAmount > 0) {
                headerBadgeHtml = `<span class="badge bg-success rounded-pill">多入帳 ${formatSignedCurrency(diffAmount)}</span>`;
            } else {
                headerBadgeHtml = `<span class="badge bg-success bg-opacity-75 rounded-pill">已入帳・相符</span>`;
            }
        } else {
            headerBadgeHtml = `<span class="badge bg-secondary rounded-pill">未入帳</span>`;
        }

        let settledDateNote = '';
        if (record.isSettled && record.settledAt) {
            const d = new Date(record.settledAt);
            if (!isNaN(d.getTime())) {
                settledDateNote = ` · 入帳於 ${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
            }
        }

        // Separated Expected / Actual / Discrepancy box
        let reconcileBoxHtml = '';
        if (record.isSettled) {
            const diffClass = getDiffColorClass(diffAmount);
            const diffText = diffAmount === 0 ? '$0（相符）' : formatSignedCurrency(diffAmount);
            reconcileBoxHtml = `
                <div class="reconcile-summary-box mt-2">
                    <div class="d-flex justify-content-between small mb-1">
                        <span class="text-muted">應入帳（原紀錄）</span>
                        <span class="fw-bold text-main-custom">$${expectedAmount.toLocaleString()}</span>
                    </div>
                    <div class="d-flex justify-content-between small mb-1">
                        <span class="text-muted">實際入帳</span>
                        <span class="fw-bold text-success">$${actualAmount.toLocaleString()}</span>
                    </div>
                    <div class="d-flex justify-content-between small pt-1 mt-1 border-top" style="border-color: var(--border-color) !important;">
                        <span class="fw-bold text-muted">單筆落差</span>
                        <span class="fw-bold ${diffClass}">${diffText}</span>
                    </div>
                </div>
                <div class="text-end mt-2">
                    <button type="button" class="btn btn-sm btn-outline-success rounded-pill px-3 fw-bold toggle-settle-btn" data-id="${record.id}" data-action="edit-settle">
                        <i class="bi bi-cash-coin me-1"></i>修改實際入帳
                    </button>
                </div>
            `;
        } else {
            reconcileBoxHtml = `
                <div class="reconcile-summary-box mt-2">
                    <div class="d-flex justify-content-between small mb-1">
                        <span class="text-muted">應入帳（原紀錄）</span>
                        <span class="fw-bold text-danger">$${expectedAmount.toLocaleString()}</span>
                    </div>
                    <div class="d-flex justify-content-between small mb-1">
                        <span class="text-muted">實際入帳</span>
                        <span class="text-muted">尚未入帳</span>
                    </div>
                    <div class="d-flex justify-content-between small pt-1 mt-1 border-top" style="border-color: var(--border-color) !important;">
                        <span class="fw-bold text-muted">單筆落差</span>
                        <span class="text-muted">--（尚未計入）</span>
                    </div>
                </div>
                <div class="text-end mt-2">
                    <button type="button" class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-bold toggle-settle-btn" data-id="${record.id}" data-action="settle">
                        <i class="bi bi-check2-circle me-1"></i>標記為已入帳
                    </button>
                </div>
            `;
        }

        // Build Breakdown Card HTML
        breakdownHtml += `
            <div class="card bg-custom-card border-0 shadow-sm rounded-4 text-main-custom p-3">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                    <h6 class="fw-bold mb-0 text-primary">${escapeHtml(record.tripName)}</h6>
                    <div class="d-flex align-items-center gap-1 flex-shrink-0">
                        ${headerBadgeHtml}
                        <span class="badge bg-light text-dark border">${days} 天</span>
                    </div>
                </div>
                <div class="small text-muted mb-2"><i class="bi bi-clock me-1"></i>${record.startTime.split('T')[0]}${settledDateNote}</div>
                <div class="d-flex justify-content-between small mb-1">
                    <span>雜費</span><span>$${allowance.toLocaleString()}</span>
                </div>
                <div class="d-flex justify-content-between small mb-1">
                    <span>交通費(含油資)</span><span>$${transport.toLocaleString()}</span>
                </div>
                <div class="d-flex justify-content-between small mb-1">
                    <span>住宿費</span><span>$${accommodation.toLocaleString()}</span>
                </div>
                <div class="d-flex justify-content-between small mb-1">
                    <span>其他費用</span><span>$${other.toLocaleString()}</span>
                </div>
                ${receiptBreakdownHtml}
                ${reconcileBoxHtml}
            </div>
        `;
    });

    if (filteredRecords.length === 0) {
        breakdownHtml = '<div class="text-center text-muted py-5">此區間沒有任何出差紀錄。</div>';
    } else if (renderedBreakdownCount === 0) {
        const emptyMsgMap = {
            settled: '此區間沒有已入帳的紀錄。',
            discrepancy: '此區間所有已入帳紀錄的金額皆與原紀錄相符，沒有落差！',
            unsettled: '此區間沒有未入帳的紀錄。',
            all: '此區間沒有任何出差紀錄。'
        };
        breakdownHtml = `<div class="text-center text-muted py-5">${emptyMsgMap[currentStatsFilter] || '沒有符合條件的紀錄。'}</div>`;
    }

    // Update Reconciliation Overview DOM
    const totalDiff = settledActualTotal - settledExpectedTotal;
    const settledCountLabelEl = document.getElementById('statSettledCountLabel');
    const settledExpectedEl = document.getElementById('statSettledExpected');
    const settledActualEl = document.getElementById('statSettledActual');
    const totalDiffEl = document.getElementById('statTotalDiff');
    const diffCardEl = document.getElementById('statDiffCard');
    const diffDetailEl = document.getElementById('statDiffDetail');
    const unsettledNoteEl = document.getElementById('statUnsettledNote');

    if (settledCountLabelEl) settledCountLabelEl.textContent = `已入帳 ${settledCount} 筆`;
    if (settledExpectedEl) settledExpectedEl.textContent = settledExpectedTotal.toLocaleString();
    if (settledActualEl) settledActualEl.textContent = settledActualTotal.toLocaleString();
    if (totalDiffEl) {
        totalDiffEl.textContent = formatSignedCurrency(totalDiff);
        totalDiffEl.style.color = totalDiff < 0 ? '#c92a2a' : (totalDiff > 0 ? '#2b8a3e' : '#212529');
    }
    if (diffCardEl) {
        diffCardEl.classList.remove('diff-card-negative', 'diff-card-positive', 'diff-card-zero');
        if (totalDiff < 0) diffCardEl.classList.add('diff-card-negative');
        else if (totalDiff > 0) diffCardEl.classList.add('diff-card-positive');
        else diffCardEl.classList.add('diff-card-zero');
    }
    if (diffDetailEl) {
        if (settledCount === 0) {
            diffDetailEl.textContent = '此區間尚無已入帳紀錄';
        } else if (discrepancyCount === 0) {
            diffDetailEl.textContent = `已入帳 ${settledCount} 筆，金額皆與原紀錄相符`;
        } else {
            const parts = [];
            if (underpaidTotal < 0) parts.push(`少領 ${formatSignedCurrency(underpaidTotal)}`);
            if (overpaidTotal > 0) parts.push(`多領 ${formatSignedCurrency(overpaidTotal)}`);
            diffDetailEl.textContent = `有落差 ${discrepancyCount} 筆（${parts.join(' / ')}）`;
        }
    }
    if (unsettledNoteEl) {
        if (unsettledCount > 0) {
            unsettledNoteEl.style.display = 'block';
            unsettledNoteEl.innerHTML = `<i class="bi bi-hourglass-split me-1"></i>另有尚未入帳 ${unsettledCount} 筆（應入帳 $${unsettledExpectedTotal.toLocaleString()}，不計入落差）`;
        } else {
            unsettledNoteEl.style.display = 'none';
            unsettledNoteEl.textContent = '';
        }
    }

    // Update Filter Pill Counts
    const countAllEl = document.getElementById('statsCountAll');
    const countSettledEl = document.getElementById('statsCountSettled');
    const countDiffEl = document.getElementById('statsCountDiff');
    const countUnsettledEl = document.getElementById('statsCountUnsettled');
    if (countAllEl) countAllEl.textContent = filteredRecords.length;
    if (countSettledEl) countSettledEl.textContent = settledCount;
    if (countDiffEl) countDiffEl.textContent = discrepancyCount;
    if (countUnsettledEl) countUnsettledEl.textContent = unsettledCount;

    // Update Category Overview DOM
    document.getElementById('statDays').textContent = `${totalDays} 天`;
    document.getElementById('statAllowance').textContent = totalAllowance.toLocaleString();
    document.getElementById('statAccommodation').textContent = totalAccommodation.toLocaleString();
    document.getElementById('statTransport').textContent = totalTransport.toLocaleString();
    document.getElementById('statOther').textContent = totalOther.toLocaleString();
    document.getElementById('statTotal').textContent = grandTotal.toLocaleString();

    document.getElementById('statsBreakdownContainer').innerHTML = breakdownHtml;
};

// Event Listeners for Filters
document.getElementById('filterStatsBtn').addEventListener('click', calculateAndRenderStats);
document.getElementById('resetStatsFilterBtn').addEventListener('click', () => {
    document.getElementById('statsStartDate').value = '';
    document.getElementById('statsEndDate').value = '';
    currentStatsFilter = 'all';
    document.querySelectorAll('#statsFilterBar .stats-filter-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.statsFilter === 'all');
    });
    calculateAndRenderStats();
});

const statsFilterBarEl = document.getElementById('statsFilterBar');
if (statsFilterBarEl) {
    statsFilterBarEl.addEventListener('click', (e) => {
        const pill = e.target.closest('.stats-filter-pill');
        if (!pill) return;
        currentStatsFilter = pill.dataset.statsFilter || 'all';
        statsFilterBarEl.querySelectorAll('.stats-filter-pill').forEach(btn => {
            btn.classList.toggle('active', btn === pill);
        });
        calculateAndRenderStats();
    });
}


// --- Search and Filter Logic for List View ---
const renderFilteredRecordsList = () => {
    recordsContainer.innerHTML = '';

    if (!currentRecords || currentRecords.length === 0) {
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

    const results = currentRecords.filter(r => {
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

// --- Locations CRUD Logic ---
let unsubscribeLocations = null;

const locationsContainer = document.getElementById('locationsContainer');
const locationModal = new bootstrap.Modal(document.getElementById('locationModal'));
const locationForm = document.getElementById('locationForm');
const locIdInput = document.getElementById('locId');
const locRegionInput = document.getElementById('locRegion');
const locNameInput = document.getElementById('locName');
const locUrlInput = document.getElementById('locUrl');
const saveLocationBtn = document.getElementById('saveLocationBtn');
const saveLocationSpinner = document.getElementById('saveLocationSpinner');

const deleteLocationConfirmModal = new bootstrap.Modal(document.getElementById('deleteLocationConfirmModal'));
const confirmDeleteLocationBtn = document.getElementById('confirmDeleteLocationBtn');
const deleteLocationSpinner = document.getElementById('deleteLocationSpinner');
let locationToDeleteId = null;
let currentLocations = [];
const locationSearchInput = document.getElementById('locationSearchInput');

function loadLocations() {
    if (unsubscribeLocations) {
        unsubscribeLocations();
    }

    // For guest mode
    if (currentUser && currentUser.isGuest) {
        currentLocations = JSON.parse(localStorage.getItem('guest_locations') || '[]');
        renderLocations();
        return;
    }

    if (!currentUser) return;

    try {
        const q = query(collection(db, "locations"));

        unsubscribeLocations = onSnapshot(q, (snapshot) => {
            currentLocations = [];
            snapshot.forEach((doc) => {
                currentLocations.push({ id: doc.id, ...doc.data() });
            });

            // Sort by createdAt descending client-side to avoid index requirement
            currentLocations.sort((a, b) => {
                const timeA = a.createdAt && a.createdAt.toDate ? a.createdAt.toDate().getTime() : 0;
                const timeB = b.createdAt && b.createdAt.toDate ? b.createdAt.toDate().getTime() : 0;
                return timeB - timeA;
            });

            renderLocations();
        }, (error) => {
            console.error("Error loading locations:", error);
            locationsContainer.innerHTML = `<div class="text-danger text-center">載入陣地資料失敗: ${error.message}</div>`;
        });
    } catch (e) {
        console.error("Setup locations listener failed", e);
    }
}

if (locationSearchInput) {
    locationSearchInput.addEventListener('input', () => {
        renderLocations();
    });
}

function renderLocations() {
    let locations = currentLocations;
    const keyword = locationSearchInput ? locationSearchInput.value.trim().toLowerCase() : '';

    if (keyword) {
        locations = locations.filter(loc => loc.name && loc.name.toLowerCase().includes(keyword));
    }
    if (!locations || locations.length === 0) {
        locationsContainer.innerHTML = `
            <div class="text-center text-muted py-5">
                <i class="bi bi-geo-alt opacity-50 mb-3 d-block" style="font-size: 3rem;"></i>
                <p>目前還沒有任何陣地圖資，點擊右上角新增吧！</p>
            </div>
        `;
        return;
    }

    // Group by region
    const grouped = {
        '北部': [],
        '中部': [],
        '南部': [],
        '東部': [],
        '外島': []
    };

    const ADMIN_EMAIL = 'hephaestus161@gmail.com';
    const isUserAdmin = currentUser && currentUser.email === ADMIN_EMAIL;

    const addLocationBtn = document.getElementById('addLocationBtn');
    if (addLocationBtn) {
        if (isUserAdmin || (currentUser && currentUser.isGuest)) {
            addLocationBtn.style.display = 'inline-block';
        } else {
            addLocationBtn.style.display = 'none';
        }
    }

    const others = [];

    locations.forEach(loc => {
        if (grouped[loc.region]) {
            grouped[loc.region].push(loc);
        } else {
            others.push(loc);
        }
    });

    let html = '';

    const currentUserId = currentUser ? currentUser.uid : null;

    let regionIndex = 0;
    const renderGroup = (regionName, locs) => {
        if (locs.length === 0) return '';

        // Ensure a unique, HTML-safe ID for the collapse section
        const regionIdSafe = `collapseRegion_${regionIndex++}`;

        // If searching, auto-expand, otherwise default to collapsed
        const isExpanded = keyword !== '' ? 'true' : 'false';
        const collapseClass = keyword !== '' ? 'collapse show' : 'collapse';
        const buttonClass = keyword !== '' ? 'accordion-button bg-custom-light text-main-custom fw-bold rounded-4 shadow-sm' : 'accordion-button collapsed bg-custom-light text-main-custom fw-bold rounded-4 shadow-sm';

        let groupHtml = `
            <div class="accordion-item bg-transparent border-0 mb-3">
                <h2 class="accordion-header" id="heading_${regionIdSafe}">
                    <button class="${buttonClass}" type="button" data-bs-toggle="collapse" data-bs-target="#${regionIdSafe}" aria-expanded="${isExpanded}" aria-controls="${regionIdSafe}" style="border: none;">
                        <i class="bi bi-geo-alt text-primary me-2"></i>
                        <span class="fw-bold text-main-custom me-2">${escapeHtml(regionName)}</span>
                        <span class="badge bg-secondary rounded-pill">${locs.length}</span>
                    </button>
                </h2>
                <div id="${regionIdSafe}" class="accordion-collapse ${collapseClass}" aria-labelledby="heading_${regionIdSafe}">
                    <div class="accordion-body p-0 mt-2 rounded-4 shadow-sm bg-custom-card">
                        <div class="list-group list-group-flush rounded-4">
        `;

        locs.forEach(loc => {
            const canEditOrDelete = isUserAdmin || (currentUser && currentUser.isGuest);
            const isOwner = currentUserId ? loc.userId === currentUserId : false;

            groupHtml += `
                <div class="list-group-item bg-transparent border-color d-flex justify-content-between align-items-center py-3">
                    <div class="d-flex flex-column gap-1">
                        <span class="fw-bold text-main-custom">${escapeHtml(loc.name)}</span>
                        ${isUserAdmin && !isOwner ? `<small class="text-muted"><i class="bi bi-person me-1"></i>建立者: ${escapeHtml(loc.userId)}</small>` : ''}
                    </div>
                    <div class="d-flex gap-2">
                        <a href="${escapeHtml(loc.mapUrl)}" target="_blank" class="btn btn-sm btn-outline-primary rounded-pill d-flex align-items-center">
                            <i class="bi bi-cursor-fill me-1"></i> 導航
                        </a>
                        ${canEditOrDelete ? `
                            <div class="dropdown">
                                <button class="btn btn-sm btn-custom-light text-main-custom rounded-circle" type="button" data-bs-toggle="dropdown" aria-expanded="false" style="width: 30px; height: 30px; padding: 0;">
                                    <i class="bi bi-three-dots-vertical"></i>
                                </button>
                                <ul class="dropdown-menu dropdown-menu-end shadow-sm border-0" style="border-radius: 12px;">
                                    <li><button class="dropdown-item edit-location-btn" data-id="${loc.id}"><i class="bi bi-pencil me-2 text-muted"></i>編輯</button></li>
                                    <li><button class="dropdown-item text-danger delete-location-btn" data-id="${loc.id}"><i class="bi bi-trash me-2"></i>刪除</button></li>
                                </ul>
                            </div>
                        ` : ''}
                    </div>
                </div>
            `;
        });

        groupHtml += `
                        </div>
                    </div>
                </div>
            </div>
        `;
        return groupHtml;
    };

    html = `<div class="accordion" id="locationsAccordion">${renderGroup('北部', grouped['北部'])}`;
    html += renderGroup('中部', grouped['中部']);
    html += renderGroup('南部', grouped['南部']);
    html += renderGroup('東部', grouped['東部']);
    html += renderGroup('外島', grouped['外島']);

    if (others.length > 0) {
        html += renderGroup('其他', others);
    }

    html += `</div>`; // Close accordion wrapper

    locationsContainer.innerHTML = html;

    // Attach events
    document.querySelectorAll('.edit-location-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = e.currentTarget.getAttribute('data-id');
            const loc = locations.find(l => l.id === id);
            if (loc) {
                document.getElementById('locationModalTitle').textContent = '編輯陣地';
                locIdInput.value = loc.id;
                locRegionInput.value = loc.region;
                locNameInput.value = loc.name;
                locUrlInput.value = loc.mapUrl;
                locationModal.show();
            }
        });
    });

    document.querySelectorAll('.delete-location-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            locationToDeleteId = e.currentTarget.getAttribute('data-id');
            deleteLocationConfirmModal.show();
        });
    });
}

// Ensure add button clears form
document.getElementById('addLocationBtn').addEventListener('click', () => {
    document.getElementById('locationModalTitle').textContent = '新增陣地';
    locationForm.reset();
    locIdInput.value = '';
});

saveLocationBtn.addEventListener('click', async () => {
    if (!locationForm.checkValidity()) {
        locationForm.reportValidity();
        return;
    }

    const locId = locIdInput.value;
    const region = locRegionInput.value;
    const name = locNameInput.value.trim();
    const mapUrl = locUrlInput.value.trim();

    if (!currentUser) {
        alert("請先登入");
        return;
    }

    saveLocationBtn.disabled = true;
    saveLocationSpinner.classList.remove('d-none');

    try {
        const locationData = {
            region,
            name,
            mapUrl,
            updatedAt: (currentUser && currentUser.isGuest) ? new Date().toISOString() : serverTimestamp()
        };

        if (currentUser && currentUser.isGuest) {
            let localData = JSON.parse(localStorage.getItem('guest_locations') || '[]');
            if (locId) {
                // Update
                const index = localData.findIndex(l => l.id === locId);
                if (index !== -1) {
                    localData[index] = { ...localData[index], ...locationData };
                }
            } else {
                // Add
                locationData.id = Date.now().toString();
                locationData.userId = 'guest_user';
                locationData.createdAt = new Date().toISOString();
                localData.unshift(locationData);
            }
            localStorage.setItem('guest_locations', JSON.stringify(localData));
            loadLocations();
        } else {
            if (locId) {
                // Update
                const locRef = doc(db, "locations", locId);
                await withTimeout(updateDoc(locRef, locationData), 15000, '更新陣地逾時');
            } else {
                // Add
                locationData.userId = currentUser.uid;
                locationData.createdAt = serverTimestamp();
                await withTimeout(addDoc(collection(db, "locations"), locationData), 15000, '新增陣地逾時');
            }
        }
        locationModal.hide();
    } catch (error) {
        console.error("Error saving location:", error);
        alert("儲存陣地失敗: " + error.message);
    } finally {
        saveLocationBtn.disabled = false;
        saveLocationSpinner.classList.add('d-none');
    }
});

confirmDeleteLocationBtn.addEventListener('click', async () => {
    if (!locationToDeleteId) return;

    confirmDeleteLocationBtn.disabled = true;
    deleteLocationSpinner.classList.remove('d-none');

    try {
        if (currentUser && currentUser.isGuest) {
            let localData = JSON.parse(localStorage.getItem('guest_locations') || '[]');
            localData = localData.filter(l => l.id !== locationToDeleteId);
            localStorage.setItem('guest_locations', JSON.stringify(localData));
            loadLocations();
        } else {
            await withTimeout(deleteDoc(doc(db, "locations", locationToDeleteId)), 15000, '刪除陣地逾時');
        }
        deleteLocationConfirmModal.hide();
        locationToDeleteId = null;
    } catch (error) {
        console.error("Error deleting location:", error);
        alert("刪除失敗: " + error.message);
    } finally {
        confirmDeleteLocationBtn.disabled = false;
        deleteLocationSpinner.classList.add('d-none');
    }
});


// --- Route Settings & Firestore Sync ---
const settingHsrKm = document.getElementById('settingHsrKm');
const settingHsrRoundTrip = document.getElementById('settingHsrRoundTrip');
const settingHsrFee = document.getElementById('settingHsrFee');
const settingBusKm = document.getElementById('settingBusKm');
const settingBusRoundTrip = document.getElementById('settingBusRoundTrip');
const settingBusFee = document.getElementById('settingBusFee');
const settingDailyAllowance = document.getElementById('settingDailyAllowance');
const saveRouteSettingsBtn = document.getElementById('saveRouteSettingsBtn');
const routeSettingsForm = document.getElementById('routeSettingsForm');

// Update local UI when inputs change
const updateSettingsUI = () => {
    if (!settingHsrKm || !settingBusKm) return;
    const hsrKm = parseFloat(settingHsrKm.value) || 0;
    settingHsrRoundTrip.textContent = (hsrKm * 2).toFixed(1).replace(/\.0$/, '');
    settingHsrFee.textContent = Math.round(hsrKm * 2 * userSettings.pricePerKm);

    const busKm = parseFloat(settingBusKm.value) || 0;
    settingBusRoundTrip.textContent = (busKm * 2).toFixed(1).replace(/\.0$/, '');
    settingBusFee.textContent = Math.round(busKm * 2 * userSettings.pricePerKm);
};

if (settingHsrKm) settingHsrKm.addEventListener('input', updateSettingsUI);
if (settingBusKm) settingBusKm.addEventListener('input', updateSettingsUI);

const loadSettings = async () => {
    // Reset global state for new load
    userSettings = {
        hsrKm: 20,
        busKm: 10,
        pricePerKm: 3,
        equipmentCatalog: [],
        defaultDailyAllowance: 400
    };

    const current = window.firebaseData ? window.firebaseData.currentUser : (typeof currentUser !== 'undefined' ? currentUser : null);
    const storageKey = (current && current.isGuest) ? 'userSettings_guest' : (current ? 'userSettings_' + current.uid : null);

    // 1. Try local storage for the specific user/guest first
    if (storageKey) {
        const localStr = localStorage.getItem(storageKey);
        if (localStr) {
            try {
                const parsed = JSON.parse(localStr);
                userSettings = { ...userSettings, ...parsed };
                if (!userSettings.equipmentCatalog) {
                    userSettings.equipmentCatalog = [];
                }
            } catch (e) { console.error('Failed to parse local settings'); }
        }
    }

    // 2. Overwrite with Cloud Sync if logged in (not guest)
    if (current && !current.isGuest) {
        try {
            const { db, doc, getDoc } = window.firebaseData;
            const docSnap = await getDoc(doc(db, "userSettings", current.uid));
            if (docSnap.exists()) {
                const cloudData = docSnap.data();
                userSettings = { ...userSettings, ...cloudData };
                if (!userSettings.equipmentCatalog) {
                    userSettings.equipmentCatalog = [];
                }
                if (storageKey) {
                    localStorage.setItem(storageKey, JSON.stringify(userSettings)); // sync to local
                }
            }
        } catch(error) {
            console.error("Error loading settings from Firestore:", error);
        }
    }

    if (settingHsrKm) settingHsrKm.value = userSettings.hsrKm;
    if (settingBusKm) settingBusKm.value = userSettings.busKm;
    updateSettingsUI();

    // Re-initialize equipment UI to reflect loaded catalog
    initEquipmentUI();
};

// Hook into Equipment Settings modal to render on open
const equipmentSettingsModalEl = document.getElementById('equipmentSettingsModal');
if (equipmentSettingsModalEl) {
    equipmentSettingsModalEl.addEventListener('show.bs.modal', () => {
        renderEquipmentSettings();
    });
}

// Populate modal inputs when opening Route Settings
const routeSettingsModalEl = document.getElementById('routeSettingsModal');
if (routeSettingsModalEl) {
    routeSettingsModalEl.addEventListener('show.bs.modal', () => {
        if (settingHsrKm) settingHsrKm.value = userSettings.hsrKm;
        if (settingBusKm) settingBusKm.value = userSettings.busKm;
        if (settingDailyAllowance) settingDailyAllowance.value = userSettings.defaultDailyAllowance || 400;
        updateSettingsUI();
    });
}

if (saveRouteSettingsBtn) {
    saveRouteSettingsBtn.addEventListener('click', async () => {
        if (routeSettingsForm && !routeSettingsForm.checkValidity()) {
            routeSettingsForm.reportValidity();
            return;
        }

        const newSettings = {
            hsrKm: parseFloat(settingHsrKm.value) || 0,
            busKm: parseFloat(settingBusKm.value) || 0,
            pricePerKm: 3,
            defaultDailyAllowance: parseFloat(settingDailyAllowance.value) || 400
        };

        // Save locally
        localStorage.setItem('userSettings', JSON.stringify(newSettings));
        userSettings = newSettings;

        alert('設定已更新！');

        // Sync to cloud
        if (window.firebaseData && window.firebaseData.currentUser && !(currentUser && currentUser.isGuest)) {
            try {
                const { db, doc, setDoc } = window.firebaseData;
                await setDoc(doc(db, "userSettings", window.firebaseData.currentUser.uid), newSettings, { merge: true });
                console.log("Settings synced to Firestore successfully.");
            } catch (error) {
                console.error("Error syncing settings to Firestore:", error);
                alert(`雲端同步失敗 (${error.code || 'unknown'}): ${error.message || '發生未知錯誤'}，但已儲存在本機`);
            }
        }

        const modalEl = document.getElementById('routeSettingsModal');
        if (modalEl) {
            const modal = bootstrap.Modal.getInstance(modalEl);
            if (modal) modal.hide();
        }

        // Trigger updates if modal is open
        if (transportTypeSelect && transportTypeSelect.value === 'public') {
            handlePublicTransitChange();
        }
    });
}

// Hook into existing global auth state updates, or handle it via a global setup.
// We can just rely on the existing observer setting window.firebaseData.
const checkAuthAndLoad = () => {
    if ((currentUser && currentUser.isGuest) || (window.firebaseData && window.firebaseData.currentUser)) {
        loadSettings();
    } else {
        setTimeout(checkAuthAndLoad, 500); // Check again in 500ms
    }
};
checkAuthAndLoad();


// Load settings initially (for guest mode / before auth loads)
loadSettings();
window.userSettings = userSettings;
window.renderEquipmentSettings = renderEquipmentSettings;

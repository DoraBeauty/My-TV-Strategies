import { appState } from './state.js';
import { showToast } from './toast.js';

let equipmentModalInstance = null;

function getEquipmentElements() {
    return {
        equipmentSummary: document.getElementById('equipmentSummary'),
        equipmentNotePreview: document.getElementById('equipmentNotePreview'),
        modalEquipmentContent: document.getElementById('equipmentModalContent'),
        modalEquipmentTotalQty: document.getElementById('modalEquipmentTotalQty'),
        modalEquipmentNote: document.getElementById('modalEquipmentNote'),
        confirmEquipmentBtn: document.getElementById('confirmEquipmentBtn'),
        equipmentModalEl: document.getElementById('equipmentModal')
    };
}

export function saveEquipmentSettings() {
    const current = window.firebaseData ? window.firebaseData.currentUser : appState.currentUser;
    const storageKey = (current && current.isGuest)
        ? 'userSettings_guest'
        : (current ? 'userSettings_' + current.uid : null);

    if (storageKey) {
        localStorage.setItem(storageKey, JSON.stringify(appState.userSettings));
    }
    if (current && !current.isGuest && window.firebaseData) {
        const { db, doc, setDoc } = window.firebaseData;
        setDoc(doc(db, 'userSettings', current.uid), appState.userSettings, { merge: true })
            .catch(error => console.error('Error syncing equipment settings to Firestore:', error));
    }
    initEquipmentUI();
}

export function renderEquipmentSettings() {
    const container = document.getElementById('equipmentSettingsContent');
    if (!container) return;
    container.innerHTML = '';

    if (!appState.userSettings.equipmentCatalog) {
        appState.userSettings.equipmentCatalog = [];
    }

    appState.userSettings.equipmentCatalog.forEach((group, groupIndex) => {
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
                showToast('裝備名稱不能為空。', 'warning');
                return;
            }
            if (group.items.some(item => item.name === trimmedName)) {
                showToast('該裝備名稱已存在於此群組中。', 'warning');
                return;
            }
            group.items.push({
                id: 'eq_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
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
                showToast('群組名稱不能為空。', 'warning');
                return;
            }
            if (appState.userSettings.equipmentCatalog.some((g, i) => i !== groupIndex && g.name === trimmedName)) {
                showToast('該群組名稱已存在。', 'warning');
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
                appState.userSettings.equipmentCatalog.splice(groupIndex, 1);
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
                    showToast('裝備名稱不能為空。', 'warning');
                    return;
                }
                if (group.items.some((i, idx) => idx !== itemIndex && i.name === trimmedName)) {
                    showToast('該裝備名稱已存在於此群組中。', 'warning');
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

    if (appState.userSettings.equipmentCatalog.length === 0) {
        container.innerHTML = '<div class="text-center text-muted my-4">尚無任何裝備群組，請點擊右上方「新增群組」</div>';
    }
}

export function calculateModalEquipmentTotal() {
    const { modalEquipmentContent, modalEquipmentTotalQty } = getEquipmentElements();
    if (!modalEquipmentContent || !modalEquipmentTotalQty) return;
    let total = 0;
    const inputs = modalEquipmentContent.querySelectorAll('.equipment-modal-qty-input');
    inputs.forEach(input => {
        const val = parseInt(input.value, 10) || 0;
        if (val > 0) total += val;
    });
    modalEquipmentTotalQty.textContent = total;
}

export function initEquipmentUI() {
    const { modalEquipmentContent, equipmentModalEl } = getEquipmentElements();
    if (!modalEquipmentContent) return;
    if (!equipmentModalInstance && equipmentModalEl) {
        equipmentModalInstance = bootstrap.Modal.getInstance(equipmentModalEl) || new bootstrap.Modal(equipmentModalEl);
    }
    modalEquipmentContent.innerHTML = '';

    const catalog = appState.userSettings.equipmentCatalog || [];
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
    const removedItems = (appState.currentEquipmentList || []).filter(eq => !knownEquipmentNames.has(eq.name) && eq.qty > 0);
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

export function updateEquipmentSummaryUI() {
    const { equipmentSummary, equipmentNotePreview } = getEquipmentElements();
    if (!equipmentSummary || !equipmentNotePreview) return;

    if (appState.currentEquipmentTotalQty === 0) {
        equipmentSummary.textContent = '未選擇';
        equipmentNotePreview.style.display = 'none';
    } else {
        const displayList = appState.currentEquipmentList.slice(0, 3).map(eq => `${eq.name}×${eq.qty}`);
        let summaryText = displayList.join('、');
        if (appState.currentEquipmentList.length > 3) {
            summaryText += '...';
        }
        summaryText += `（共 ${appState.currentEquipmentTotalQty} 門）`;
        equipmentSummary.textContent = summaryText;

        if (appState.currentEquipmentNote) {
            equipmentNotePreview.textContent = appState.currentEquipmentNote;
            equipmentNotePreview.style.display = 'block';
        } else {
            equipmentNotePreview.style.display = 'none';
        }
    }
}

export function initEquipmentModule() {
    const {
        modalEquipmentContent,
        modalEquipmentNote,
        confirmEquipmentBtn,
        equipmentModalEl
    } = getEquipmentElements();

    const btnAddEquipmentGroup = document.getElementById('btnAddEquipmentGroup');
    if (btnAddEquipmentGroup) {
        btnAddEquipmentGroup.addEventListener('click', () => {
            const newName = prompt('請輸入新群組名稱：');
            if (!newName) return;
            const trimmedName = newName.trim();
            if (!trimmedName) {
                showToast('群組名稱不能為空。', 'warning');
                return;
            }
            if (!appState.userSettings.equipmentCatalog) {
                appState.userSettings.equipmentCatalog = [];
            }
            if (appState.userSettings.equipmentCatalog.some(g => g.name === trimmedName)) {
                showToast('該群組名稱已存在。', 'warning');
                return;
            }
            appState.userSettings.equipmentCatalog.push({
                id: 'group_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
                name: trimmedName,
                items: []
            });
            saveEquipmentSettings();
            renderEquipmentSettings();
        });
    }

    if (confirmEquipmentBtn) {
        confirmEquipmentBtn.addEventListener('click', () => {
            appState.currentEquipmentList = [];
            appState.currentEquipmentTotalQty = 0;

            const inputs = modalEquipmentContent.querySelectorAll('.equipment-modal-qty-input');
            inputs.forEach(input => {
                const qty = parseInt(input.value, 10) || 0;
                if (qty > 0) {
                    appState.currentEquipmentList.push({ name: input.dataset.name, qty });
                    appState.currentEquipmentTotalQty += qty;
                }
            });

            appState.currentEquipmentNote = modalEquipmentNote.value.trim();
            updateEquipmentSummaryUI();
            const modalEl = document.getElementById('equipmentModal');
            const equipmentModal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
            equipmentModal.hide();
        });
    }

    if (equipmentModalEl) {
        const openBtn = document.getElementById('openEquipmentModalBtn');
        if (openBtn) {
            openBtn.addEventListener('click', () => {
                const equipmentModal = bootstrap.Modal.getInstance(equipmentModalEl) || new bootstrap.Modal(equipmentModalEl);
                equipmentModal.show();
            });
        }

        equipmentModalEl.addEventListener('show.bs.modal', () => {
            const inputs = modalEquipmentContent.querySelectorAll('.equipment-modal-qty-input');
            inputs.forEach(input => { input.value = ''; });

            appState.currentEquipmentList.forEach(eq => {
                const escapedName = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(eq.name) : eq.name.replace(/"/g, '\\"');
                const input = modalEquipmentContent.querySelector(`.equipment-modal-qty-input[data-name="${escapedName}"]`);
                if (input) input.value = eq.qty;
            });

            modalEquipmentNote.value = appState.currentEquipmentNote;
            calculateModalEquipmentTotal();
        });
    }

    const equipmentSettingsModalEl = document.getElementById('equipmentSettingsModal');
    if (equipmentSettingsModalEl) {
        equipmentSettingsModalEl.addEventListener('show.bs.modal', () => {
            renderEquipmentSettings();
        });
    }

    initEquipmentUI();
    window.renderEquipmentSettings = renderEquipmentSettings;
}

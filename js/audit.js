import { appState } from './state.js';
import { escapeHtml } from './utils.js';

export const logAction = async (actionType, tripName, details = null) => {
    if (!window.firebaseData) return;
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
            const raw = localStorage.getItem('guest_audit_logs');
            const logs = raw ? JSON.parse(raw) : [];
            const newLog = { ...logData, id: Date.now().toString(), createdAt: new Date().toISOString() };
            logs.unshift(newLog);
            localStorage.setItem('guest_audit_logs', JSON.stringify(logs));
            fetchAndRenderAuditLogs();
        } else {
            await addDoc(collection(db, 'auditLogs'), logData);
        }
    } catch (e) {
        console.error('Failed to log action:', e);
    }
};

export const fetchAndRenderAuditLogs = async () => {
    if (!window.firebaseData) return;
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
            const allLogs = raw ? JSON.parse(raw) : [];

            fetchedLogs = allLogs.filter(log => {
                const logTime = new Date(log.createdAt).getTime();
                return logTime >= cutoffTime;
            });

            if (fetchedLogs.length !== allLogs.length) {
                localStorage.setItem('guest_audit_logs', JSON.stringify(fetchedLogs));
            }
        } else {
            const q = query(
                collection(db, 'auditLogs'),
                where('userId', '==', currentUser.uid),
                orderBy('createdAt', 'desc')
            );
            const snapshot = await getDocs(q);
            const deletePromises = [];

            snapshot.forEach(docSnap => {
                const data = docSnap.data();
                let logTime = 0;
                if (data.createdAt && data.createdAt.toDate) {
                    logTime = data.createdAt.toDate().getTime();
                } else if (data.createdAt) {
                    logTime = new Date(data.createdAt).getTime();
                }

                if (logTime >= cutoffTime) {
                    fetchedLogs.push({ id: docSnap.id, ...data });
                } else {
                    deletePromises.push(
                        deleteDoc(doc(db, 'auditLogs', docSnap.id))
                            .catch(e => console.error('Error deleting old audit log', e))
                    );
                }
            });

            if (deletePromises.length > 0) {
                Promise.all(deletePromises);
            }
        }

        appState.currentAuditLogs = fetchedLogs;
        renderAuditLogs();
    } catch (error) {
        container.innerHTML = `<div class="col-12 text-center text-danger py-4 small">讀取紀錄失敗<br><span class="text-muted mt-2 d-block" style="font-size:0.7rem;">(若為「需建立索引」錯誤，請至 Firebase Console 設定 Composite Index)</span></div>`;
        console.error('Fetch audit logs error:', error);
    }
};

export const renderAuditLogs = () => {
    const container = document.getElementById('auditLogsContainer');
    if (!container) return;

    const auditLogs = appState.currentAuditLogs || [];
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

        let dateStr = '';
        if (log.createdAt && log.createdAt.toDate) {
            dateStr = log.createdAt.toDate().toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        } else if (log.createdAt) {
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

import { appState } from './state.js';
import {
    getCompleteTransportCost,
    getExpectedAmount,
    getActualSettledAmount,
    getSettlementDiff
} from './utils.js';
import { showToast } from './toast.js';

export function initCsvExport() {
    const exportBtn = document.getElementById('exportBtn');
    if (!exportBtn) return;

    exportBtn.addEventListener('click', () => {
        if (!appState.currentRecords || appState.currentRecords.length === 0) {
            showToast('沒有可匯出的紀錄。', 'warning');
            return;
        }

        const headers = [
            '出差名稱', '地點', '拜訪單位', '帶隊官', '同行',
            '開始時間', '結束時間', '雜費', '交通方式', '駕駛',
            '里程數', '交通費', '發票總計', '應入帳金額', '實際入帳金額',
            '金額落差', '狀態', '入帳日期', '驗證裝備', '裝備備註'
        ];

        const typeMap = { car: '自行開車', motorcycle: '自行騎車', public: '大眾/其他' };

        const rows = appState.currentRecords.map(r => {
            let receiptTotal = 0;
            if (r.receipts) r.receipts.forEach(x => { receiptTotal += x.price; });

            let equipmentStr = '';
            if (r.equipmentList && r.equipmentTotalQty > 0) {
                const displayList = r.equipmentList.map(eq => `${eq.name}×${eq.qty}`);
                equipmentStr = `${displayList.join('、')}（共 ${r.equipmentTotalQty} 門）`;
            }

            const equipmentNoteStr = r.equipmentNote || '';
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

            const companionsStr = Array.isArray(r.companions)
                ? r.companions.join(', ')
                : (r.companions || '');

            const row = [
                `"${(r.tripName || '').replace(/"/g, '""')}"`,
                `"${(r.location || '').replace(/"/g, '""')}"`,
                `"${(r.visitingUnit || '').replace(/"/g, '""')}"`,
                `"${(r.leader || '').replace(/"/g, '""')}"`,
                `"${companionsStr.replace(/"/g, '""')}"`,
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
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `差旅費紀錄_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast(`已匯出 ${appState.currentRecords.length} 筆紀錄為 CSV`, 'success');
    });
}

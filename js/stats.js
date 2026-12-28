import { appState } from './state.js';
import {
    escapeHtml,
    getCompleteTransportCost,
    getExpectedAmount,
    getActualSettledAmount,
    getSettlementDiff,
    formatSignedCurrency,
    getDiffColorClass
} from './utils.js';

let currentStatsFilter = 'all';

export const calculateAndRenderStats = () => {
    if (!appState.currentRecords) return;

    const startFilter = document.getElementById('statsStartDate').value;
    const endFilter = document.getElementById('statsEndDate').value;

    let filteredRecords = [...appState.currentRecords];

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
        let days = 1;
        if (record.startTime && record.endTime) {
            const msStart = new Date(record.startTime).getTime();
            const msEnd = new Date(record.endTime).getTime();
            if (msEnd > msStart) {
                days = Math.max(1, Math.ceil((msEnd - msStart) / (1000 * 60 * 60 * 24)));
            }
        }
        totalDays += days;

        const allowance = record.allowance || 0;
        totalAllowance += allowance;

        let transport = getCompleteTransportCost(record);
        let accommodation = 0;
        let other = 0;

        let receiptBreakdownHtml = '';
        if (record.receipts && record.receipts.length > 0) {
            record.receipts.forEach(receipt => {
                const name = receipt.name.toLowerCase();
                const price = receipt.price || 0;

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

function formatYmdLocal(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getQuickRangeDates(rangeKey) {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();

    switch (rangeKey) {
        case 'this-month':
            return {
                start: formatYmdLocal(new Date(year, month, 1)),
                end: formatYmdLocal(new Date(year, month + 1, 0))
            };
        case 'last-month':
            return {
                start: formatYmdLocal(new Date(year, month - 1, 1)),
                end: formatYmdLocal(new Date(year, month, 0))
            };
        case 'this-quarter': {
            const qStartMonth = Math.floor(month / 3) * 3;
            return {
                start: formatYmdLocal(new Date(year, qStartMonth, 1)),
                end: formatYmdLocal(new Date(year, qStartMonth + 3, 0))
            };
        }
        case 'this-year':
            return {
                start: formatYmdLocal(new Date(year, 0, 1)),
                end: formatYmdLocal(new Date(year, 11, 31))
            };
        case 'all':
        default:
            return { start: '', end: '' };
    }
}

function setActiveQuickRangePill(rangeKey) {
    document.querySelectorAll('#statsQuickRangeBar .stats-filter-pill').forEach(btn => {
        btn.classList.toggle('active', rangeKey !== null && btn.dataset.range === rangeKey);
    });
}

export function initStats() {
    const startInput = document.getElementById('statsStartDate');
    const endInput = document.getElementById('statsEndDate');

    const quickRangeBar = document.getElementById('statsQuickRangeBar');
    if (quickRangeBar) {
        quickRangeBar.addEventListener('click', (e) => {
            const pill = e.target.closest('.stats-filter-pill');
            if (!pill) return;
            const rangeKey = pill.dataset.range || 'all';
            const { start, end } = getQuickRangeDates(rangeKey);
            if (startInput) startInput.value = start;
            if (endInput) endInput.value = end;
            setActiveQuickRangePill(rangeKey);
            calculateAndRenderStats();
        });
    }

    const handleManualDateChange = () => {
        const hasAny = (startInput && startInput.value) || (endInput && endInput.value);
        setActiveQuickRangePill(hasAny ? null : 'all');
        calculateAndRenderStats();
    };
    if (startInput) startInput.addEventListener('change', handleManualDateChange);
    if (endInput) endInput.addEventListener('change', handleManualDateChange);

    const filterBtn = document.getElementById('filterStatsBtn');
    if (filterBtn) {
        filterBtn.addEventListener('click', calculateAndRenderStats);
    }

    const resetBtn = document.getElementById('resetStatsFilterBtn');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            if (startInput) startInput.value = '';
            if (endInput) endInput.value = '';
            setActiveQuickRangePill('all');
            currentStatsFilter = 'all';
            document.querySelectorAll('#statsFilterBar .stats-filter-pill').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.statsFilter === 'all');
            });
            calculateAndRenderStats();
        });
    }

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
}

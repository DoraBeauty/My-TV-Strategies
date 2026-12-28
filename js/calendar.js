import { appState } from './state.js';

let currentDate = new Date();
let selectedDate = new Date();
let selectedDateStr = new Date().toISOString().slice(0, 10);
let renderRecordCardFn = null;

export function initCalendar(renderRecordCard) {
    renderRecordCardFn = renderRecordCard;
}

export function renderCalendarList() {
    const calendarRecordsContainer = document.getElementById('calendarRecordsContainer');
    if (!calendarRecordsContainer) return;

    calendarRecordsContainer.innerHTML = '';

    const filteredRecords = (appState.currentRecords || []).filter(r => {
        const rStartStr = r.startTime.slice(0, 10);
        const rEndStr = r.endTime.slice(0, 10);
        return selectedDateStr >= rStartStr && selectedDateStr <= rEndStr;
    });

    if (filteredRecords.length === 0) {
        calendarRecordsContainer.innerHTML = '<div class="col-12 text-center text-muted py-4 small">本日無出差紀錄</div>';
    } else if (renderRecordCardFn) {
        filteredRecords.forEach(r => renderRecordCardFn(r, calendarRecordsContainer));
    }
}

export function updateCalendarRecords() {
    if (!appState.currentRecords) return;

    const allDayWrappers = document.querySelectorAll('.calendar-day-wrapper');
    if (allDayWrappers.length === 0) return;

    document.querySelectorAll('.trip-highlight').forEach(el => el.remove());

    const cellMap = {};
    allDayWrappers.forEach(wrapper => {
        if (wrapper.dataset.date) {
            cellMap[wrapper.dataset.date] = wrapper;
        }
    });

    appState.currentRecords.forEach(record => {
        if (!record.startTime || !record.endTime) return;

        const startStr = record.startTime.split('T')[0];
        const endStr = record.endTime.split('T')[0];
        const startDate = new Date(startStr);
        const endDate = new Date(endStr);
        const isSingleDay = startStr === endStr;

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

    renderCalendarList();
}

function createCalendarDay(year, month, day, isOtherMonth) {
    const dateObj = new Date(year, month, day);
    const wrapper = document.createElement('div');
    wrapper.className = 'calendar-day-wrapper';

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

        const selY = selectedDate.getFullYear();
        const selM = String(selectedDate.getMonth() + 1).padStart(2, '0');
        const selD = String(selectedDate.getDate()).padStart(2, '0');
        selectedDateStr = `${selY}-${selM}-${selD}`;

        const selectedDateTitle = document.getElementById('selectedDateTitle');
        if (selectedDateTitle) {
            const now = new Date();
            const isToday = selY === now.getFullYear() &&
                            selectedDate.getMonth() === now.getMonth() &&
                            selectedDate.getDate() === now.getDate();
            selectedDateTitle.textContent = isToday ? '今天' : `${selM}月${selD}日`;
        }

        renderCustomCalendar();
    };

    wrapper.appendChild(cell);
    return wrapper;
}

export function renderCustomCalendar() {
    const calendarContainer = document.getElementById('calendar');
    if (!calendarContainer) return;

    calendarContainer.innerHTML = '';
    calendarContainer.className = 'custom-calendar text-main-custom';

    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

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

    const weekdays = document.createElement('div');
    weekdays.className = 'calendar-weekdays';
    ['日', '一', '二', '三', '四', '五', '六'].forEach(day => {
        const div = document.createElement('div');
        div.textContent = day;
        weekdays.appendChild(div);
    });
    calendarContainer.appendChild(weekdays);

    const grid = document.createElement('div');
    grid.className = 'calendar-grid';

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const prevLastDay = new Date(year, month, 0);
    const startDayIndex = firstDay.getDay();

    for (let i = startDayIndex - 1; i >= 0; i--) {
        grid.appendChild(createCalendarDay(year, month - 1, prevLastDay.getDate() - i, true));
    }
    for (let i = 1; i <= lastDay.getDate(); i++) {
        grid.appendChild(createCalendarDay(year, month, i, false));
    }
    const totalCells = grid.children.length;
    for (let i = 1; i <= (42 - totalCells); i++) {
        grid.appendChild(createCalendarDay(year, month + 1, i, true));
    }

    calendarContainer.appendChild(grid);
    updateCalendarRecords();
}


export const getLocalToday = (): string => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const parseLocalDate = (dateStr: string): Date => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
};

export const addDaysToLocalDate = (dateStr: string, days: number): string => {
    const d = parseLocalDate(dateStr);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const normalizeDate = (dateStr: string | undefined): string => {
    if (!dateStr || dateStr === 'null') {
        return getLocalToday();
    }

    const trimmed = dateStr.trim();

    // 1. Direct YYYY-MM-DD or YYYY-M-D check (avoid UTC midnight shift from new Date("YYYY-MM-DD")!)
    const isoDateMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (isoDateMatch) {
        const year = Number(isoDateMatch[1]);
        const month = Number(isoDateMatch[2]);
        const day = Number(isoDateMatch[3]);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
            return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }

    // 2. DD/MM/YYYY or DD-MM-YYYY format (common Italian format)
    const euDateMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (euDateMatch) {
        const day = Number(euDateMatch[1]);
        const month = Number(euDateMatch[2]);
        const year = Number(euDateMatch[3]);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
            return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }

    try {
        // 3. Full ISO timestamps or localized date strings
        const dateObj = new Date(trimmed);
        if (isNaN(dateObj.getTime())) {
            return getLocalToday();
        }
        const year = dateObj.getFullYear();
        const month = String(dateObj.getMonth() + 1).padStart(2, '0');
        const day = String(dateObj.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    } catch {
        return getLocalToday();
    }
};

export const getWeekRange = (dateInput?: Date | string): { start: string; end: string; label: string } => {
    let d: Date;
    if (!dateInput) {
        d = new Date();
    } else if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        d = parseLocalDate(dateInput);
    } else {
        d = new Date(dateInput);
    }

    // Monday is first day of the week
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    
    const monday = new Date(d);
    monday.setDate(diff);
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    const format = (dt: Date) => {
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    };

    const start = format(monday);
    const end = format(sunday);
    const label = `${monday.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${sunday.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

    return { start, end, label };
};

export const offsetWeek = (weekStartDate: string, weekOffset: number): { start: string; end: string; label: string } => {
    const d = parseLocalDate(weekStartDate);
    d.setDate(d.getDate() + (weekOffset * 7));
    return getWeekRange(d);
};

import React, { useState } from 'react';
import { Calendar } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import CalendarWidget from '../components/CalendarWidget';
import { useStudy } from '../context/StudyContext';

const CalendarPage = () => {
    const { t } = useStudy();
    const [isDayOpen, setIsDayOpen] = useState(false);
    
    return (
        <div className="p-8 max-w-[1600px] mx-auto min-h-screen animate-fade-in">
            <div className={`transition-all duration-300 ${isDayOpen ? 'blur-sm opacity-50 pointer-events-none' : ''}`}>
                <PageHeader 
                    title={t('nav.calendar')} 
                    icon={Calendar}
                />
            </div>
            
            <div className="mt-6">
                <CalendarWidget onDaySelect={setIsDayOpen} />
            </div>
        </div>
    );
};

export default CalendarPage;
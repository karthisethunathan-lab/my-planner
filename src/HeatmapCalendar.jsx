import React from 'react';

const HeatmapCalendar = ({ data, isDarkMode }) => {
  // data is an object mapping "YYYY-MM-DD" to check-in counts (number)

  // 1. Get range: last 365 days
  const today = new Date();
  const dates = [];
  
  // Go back 364 days ago
  const startDate = new Date();
  startDate.setDate(today.getDate() - 364);

  // Generate 365 days
  let current = new Date(startDate.getTime());
  while (current <= today) {
    dates.push(new Date(current.getTime()));
    current.setDate(current.getDate() + 1);
  }

  // 2. Group into weeks (column arrays of 7 slots)
  // We want columns representing weeks, rows representing Sunday (0) to Saturday (6)
  const columns = [];
  let currentWeek = Array(7).fill(null);

  dates.forEach((date) => {
    const dayOfWeek = date.getDay(); // 0 is Sunday, 6 is Saturday
    currentWeek[dayOfWeek] = date;

    if (dayOfWeek === 6 || date.getTime() === today.getTime()) {
      columns.push(currentWeek);
      currentWeek = Array(7).fill(null);
    }
  });

  // Helper to format date as key YYYY-MM-DD
  const formatDateString = (d) => {
    if (!d) return '';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const getCellColor = (count) => {
    if (!count || count <= 0) {
      return isDarkMode ? '#1e293b' : '#e2e8f0'; // light gray / slate
    }
    if (count === 1) return '#20758540'; // 25% opacity
    if (count === 2) return '#20758580'; // 50% opacity
    if (count === 3) return '#207585c0'; // 75% opacity
    return '#207585'; // 100% opacity
  };

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  
  // To render month labels on top, we can scan columns and mark where a new month starts
  const monthLabels = [];
  columns.forEach((week, colIdx) => {
    // Find the first non-null date in this week
    const firstDate = week.find(d => d !== null);
    if (firstDate && firstDate.getDate() <= 7) {
      monthLabels.push({
        label: months[firstDate.getMonth()],
        index: colIdx
      });
    }
  });

  return (
    <div className="heatmap-container" style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      padding: '20px',
      backgroundColor: isDarkMode ? '#111e36' : '#ffffff',
      borderRadius: '12px',
      overflowX: 'auto',
      width: '100%',
      maxWidth: '100%',
      boxSizing: 'border-box'
    }}>
      <div style={{ minWidth: '760px' }}>
        {/* Month Labels */}
        <div style={{ display: 'flex', marginLeft: '30px', marginBottom: '8px', fontSize: '11px', color: '#64748b', height: '16px', position: 'relative' }}>
          {monthLabels.map((m, idx) => (
            <div 
              key={idx} 
              style={{ 
                position: 'absolute', 
                left: `${m.index * 13.5}px`, 
                whiteSpace: 'nowrap'
              }}
            >
              {m.label}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '4px' }}>
          {/* Day of Week Labels */}
          <div style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            justifyContent: 'space-between', 
            height: '88px', 
            fontSize: '9px', 
            color: '#94a3b8', 
            width: '24px', 
            paddingRight: '6px',
            textAlign: 'right',
            lineHeight: '11px'
          }}>
            <span>Sun</span>
            <span>Tue</span>
            <span>Thu</span>
            <span>Sat</span>
          </div>

          {/* Grid columns */}
          <div style={{ display: 'flex', gap: '3.5px' }}>
            {columns.map((week, colIdx) => (
              <div key={colIdx} style={{ display: 'flex', flexDirection: 'column', gap: '3.5px' }}>
                {week.map((date, rowIdx) => {
                  if (!date) {
                    return (
                      <div 
                        key={rowIdx} 
                        style={{ 
                          width: '10px', 
                          height: '10px', 
                          backgroundColor: 'transparent' 
                        }} 
                      />
                    );
                  }
                  const dateStr = formatDateString(date);
                  const count = data[dateStr] || 0;
                  const color = getCellColor(count);
                  const formattedDisplayDate = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
                  const tooltipText = `${count} habit${count === 1 ? '' : 's'} completed on ${formattedDisplayDate}`;

                  return (
                    <div 
                      key={rowIdx} 
                      title={tooltipText}
                      style={{ 
                        width: '10px', 
                        height: '10px', 
                        backgroundColor: color, 
                        borderRadius: '2px',
                        cursor: 'pointer',
                        transition: 'transform 0.1s'
                      }}
                      onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.2)'}
                      onMouseOut={(e) => e.currentTarget.style.transform = 'none'}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Heatmap Legend */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '4px', marginTop: '12px', fontSize: '11px', color: '#64748b', marginRight: '4px' }}>
          <span>Less</span>
          <div style={{ width: '10px', height: '10px', backgroundColor: getCellColor(0), borderRadius: '2px' }} />
          <div style={{ width: '10px', height: '10px', backgroundColor: getCellColor(1), borderRadius: '2px' }} />
          <div style={{ width: '10px', height: '10px', backgroundColor: getCellColor(2), borderRadius: '2px' }} />
          <div style={{ width: '10px', height: '10px', backgroundColor: getCellColor(3), borderRadius: '2px' }} />
          <div style={{ width: '10px', height: '10px', backgroundColor: getCellColor(4), borderRadius: '2px' }} />
          <span>More</span>
        </div>
      </div>
    </div>
  );
};

export default HeatmapCalendar;

// Habit suggestions and small helpers shared by the Habits page, the Add Habit sheet and the planner.
/* ------------------------------------------------------------------------ */
/* Suggested habits, grouped. Names are kept exactly as before so habits     */
/* users already added from suggestions still show as "added".              */
/* ------------------------------------------------------------------------ */
export const HABIT_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'health', label: 'Health' },
  { id: 'mind', label: 'Mind' },
  { id: 'learning', label: 'Learning' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'life', label: 'Home & people' },
];

export const HABIT_SUGGESTIONS_POOL = [
  { name: "⏰ Wake up early at 5:00 AM", freqType: "daily", freqValue: 1, cat: 'productivity' },
  { name: "💪 1 Hour full gym workout session", freqType: "weekly", freqValue: 5, cat: 'fitness' },
  { name: "🏊‍♂️ 30 Minutes of swimming laps", freqType: "weekly", freqValue: 3, cat: 'fitness' },
  { name: "🚶‍♂️ Walk 5,000 steps throughout the day", freqType: "daily", freqValue: 1, cat: 'fitness' },
  { name: "🏃‍♂️ Jog or run for 20 minutes outside", freqType: "weekly", freqValue: 4, cat: 'fitness' },
  { name: "💧 Drink 4 liters of pure water", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🧘‍♂️ 15 Minutes of full-body stretching / yoga", freqType: "daily", freqValue: 1, cat: 'fitness' },
  { name: "🥗 Eat a healthy green salad or vegetables", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🍎 Swap junk food snacks for a fresh fruit", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🛌 Get 7 to 8 hours of restful sleep", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🚫 Avoid all processed sugary drinks and sodas", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🚴‍♂️ 30 Minutes of outdoor cycling or stationary bike", freqType: "weekly", freqValue: 3, cat: 'fitness' },
  { name: "🛹 10 Minutes of core strengthening exercises", freqType: "daily", freqValue: 1, cat: 'fitness' },
  { name: "🦷 Floss and brush teeth thoroughly before bed", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🥛 Drink a warm glass of water right after waking up", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "💻 1 Hour of dedicated coding practice", freqType: "weekly", freqValue: 5, cat: 'learning' },
  { name: "📚 Read 20 pages of an educational book", freqType: "daily", freqValue: 1, cat: 'learning' },
  { name: "🎧 Listen to 30 minutes of a learning podcast", freqType: "daily", freqValue: 1, cat: 'learning' },
  { name: "📐 Solve 1 logical programming math puzzle", freqType: "daily", freqValue: 1, cat: 'learning' },
  { name: "📝 Spend 5 minutes planning tomorrow's top goals", freqType: "daily", freqValue: 1, cat: 'productivity' },
  { name: "💼 45 Minutes of completely focused deep work", freqType: "weekly", freqValue: 5, cat: 'productivity' },
  { name: "💸 Log all of today's personal cash expenses", freqType: "daily", freqValue: 1, cat: 'productivity' },
  { name: "🗣️ Practice speaking or learning a foreign language", freqType: "daily", freqValue: 1, cat: 'learning' },
  { name: "🎨 Spend 20 minutes sketching design concepts", freqType: "weekly", freqValue: 3, cat: 'learning' },
  { name: "🧹 Clear and organize your digital desktop files", freqType: "weekly", freqValue: 1, cat: 'productivity' },
  { name: "📱 Stay off your phone for 1 hour after waking up", freqType: "daily", freqValue: 1, cat: 'mind' },
  { name: "🤝 Focus fully on active listening without interrupting", freqType: "daily", freqValue: 1, cat: 'life' },
  { name: "✍️ Write down 3 simple things you are grateful for", freqType: "daily", freqValue: 1, cat: 'mind' },
  { name: "🌬️ Take 3 deep slow breaths when feeling stressed", freqType: "daily", freqValue: 1, cat: 'mind' },
  { name: "☀️ Get 10 minutes of direct morning sunlight", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🧼 Spend 10 minutes cleaning up your living room", freqType: "daily", freqValue: 1, cat: 'life' },
  { name: "📞 Call or text a close friend or family member", freqType: "weekly", freqValue: 3, cat: 'life' },
  { name: "🤐 Complete 24 hours without complaining out loud", freqType: "daily", freqValue: 1, cat: 'mind' },
  { name: "🪴 Do one kind random favor for another person", freqType: "weekly", freqValue: 2, cat: 'life' },
  { name: "🛑 No screen time or phones 30 minutes before sleep", freqType: "daily", freqValue: 1, cat: 'mind' },
  { name: "🧘‍♂️ 10 Minutes of quiet sitting or breathing meditation", freqType: "daily", freqValue: 1, cat: 'mind' },
  { name: "🥬 Drink one cup of green tea or healthy herbal tea", freqType: "daily", freqValue: 1, cat: 'health' },
  { name: "🚶‍♂️ Walk for 10 minutes right after eating dinner", freqType: "daily", freqValue: 1, cat: 'fitness' },
  { name: "🧺 Wash your laundry and arrange your wardrobe", freqType: "weekly", freqValue: 1, cat: 'life' },
  { name: "🏆 Review your main vision goals for this year", freqType: "weekly", freqValue: 1, cat: 'productivity' },
];

// "💪 1 Hour full gym…" → { emoji: "💪", text: "1 Hour full gym…" }
const EMOJI_LEAD = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier}|♀|♂)*️?)\s*/u;
export const splitHabitName = (name = '') => {
  const m = name.match(EMOJI_LEAD);
  return m ? { emoji: m[1], text: name.slice(m[0].length) } : { emoji: '', text: name };
};

const normalize = (s) => (s || '').toLowerCase().trim();
export const isHabitAdded = (goals, name) => (goals || []).some(g => normalize(g?.name) === normalize(name));

export const describeFrequency = (type, value, daysInMonth = 30) => {
  if (type === 'daily') return 'Every day';
  if (type === 'alternate') return `Every other day (${Math.ceil(daysInMonth / 2)} days)`;
  if (type === 'weekly') return `${value}× a week`;
  if (type === 'monthly') return `${value}× a month`;
  return '';
};

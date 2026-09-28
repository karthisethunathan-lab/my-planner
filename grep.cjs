const fs = require('fs');
const path = require('path');

const fileToSearch = path.join(__dirname, 'src', 'MonthlyPlanner.jsx');
const keyword = process.argv[2];

if (!keyword) {
  console.error('Please specify a search term.');
  process.exit(1);
}

if (!fs.existsSync(fileToSearch)) {
  console.error('File not found:', fileToSearch);
  process.exit(1);
}

const lines = fs.readFileSync(fileToSearch, 'utf8').split('\n');
console.log(`Searching for "${keyword}" in ${fileToSearch}:`);
lines.forEach((line, idx) => {
  if (line.includes(keyword)) {
    console.log(`${idx + 1}: ${line.trim()}`);
  }
});

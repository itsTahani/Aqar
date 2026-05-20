const fs = require('fs');
const path = require('path');

function loadConfig() {
    // تحديد المسار بناءً على مكان تشغيل المشروع
    const configPath = path.resolve(process.cwd(), 'config.json');
    const rawData = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(rawData);
}

module.exports = { loadConfig };
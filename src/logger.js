//const fs = require('fs');
//const path = require('path');

//function saveLog(data, type, city) {
//    const logDir = path.resolve(process.cwd(), 'logs');
//    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir);

//    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
//    const logPath = path.join(logDir, `${type}_${city}_${timestamp}.log`);

//    let content = `=== ${type.toUpperCase()} REPORT - ${city} ===\n`;
//    content += `Timestamp: ${new Date().toLocaleString()}\n`;
//    content += `Total Scraped: ${data.length}\n`;
//    content += `==========================================\n\n`;

//    data.forEach((item, index) => {
//        content += `   ID: ${item.ID}\n`;
//        content += `   Requested_Neighborhoods: ${item.Requested_Neighborhoods}\n`;
//        content += `   Property_Type: ${item.Property_Type}\n`;
//        content += `   Budget: ${item.Budget}\n`;
//        content += `   Area: ${item.Area}\n`;
//        content += `   Description: ${item.Description}\n`;
//        content += `   Property_Link: ${item.Property_Link}\n`;
//        content += `   Type: ${item.Type}\n`;
//        content += `   Contact: ${item.Mobile}\n`;
//        content += `------------------------------------------\n`;
//    });
//    //data.forEach((item, index) => {
//    //    content += `${index + 1}. [ITEM DETAILS]\n`;
        
//    //    // هنا التعديل السحري: يمر على كل الخانات اللي سحبناها ويطبعها
//    //    for (const [key, value] of Object.entries(item)) {
//    //        content += `   ${key}: ${value}\n`;
//    //    }

//    //    content += `------------------------------------------\n`;
//    //});

//    fs.writeFileSync(logPath, content, 'utf8');
//    //console.log(`[LOGGER] Log saved: ${logPath}`);
//}

//module.exports = { saveLog };






const fs = require('fs');
const path = require('path');

function saveRequestsLog(data, type, city) {
    const logDir = path.resolve(process.cwd(), 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const logPath = path.join(logDir, `${type}_${city}_${timestamp}.log`);

    let content = `=== ${type.toUpperCase()} REPORT - ${city} ===\n`;
    content += `Timestamp: ${new Date().toLocaleString()}\n`;
    content += `Total Scraped: ${data.length}\n`;
    content += `==========================================\n\n`;

    data.forEach((item, index) => {
        content += `   ID: ${item.ID}\n`;

        content += `   Requested_Neighborhoods: ${item.Neighborhoods}\n`;
        content += `   Property_Type: ${item.Property_Type}\n`;
        content += `   Budget: ${item.Budget}\n`;
        content += `   Area: ${item.Area}\n`;
        content += `   Description: ${item.Description}\n`;
        content += `   Property_Link: ${item.Property_Link}\n`;
        content += `   Type: ${item.Type}\n`;
        content += `   Contact: ${item.Mobile}\n`;
        content += `------------------------------------------\n`;
    });
    
    //data.forEach((item, index) => {
    //    content += `${index + 1}. [ITEM DETAILS]\n`;

    //    // هنا التعديل السحري: يمر على كل الخانات اللي سحبناها ويطبعها
    //    for (const [key, value] of Object.entries(item)) {
    //        content += `   ${key}: ${value}\n`;
    //    }

    //    content += `------------------------------------------\n`;
    //});

    fs.writeFileSync(logPath, content, 'utf8');
    //console.log(`[LOGGER] Log saved: ${logPath}`);
}



function saveOffersLog(data, type, city) {
    const logDir = path.resolve(process.cwd(), 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const logPath = path.join(logDir, `${type}_${city}_${timestamp}.log`);

    let content = `=== ${type.toUpperCase()} REPORT - ${city} ===\n`;
    content += `Timestamp: ${new Date().toLocaleString()}\n`;
    content += `Total Scraped: ${data.length}\n`;
    content += `==========================================\n\n`;

    //data.forEach((item, index) => {
    //    content += `   ID: ${item.ID}\n`;
    //    content += `   Requested_Neighborhoods: ${item.Requested_Neighborhoods}\n`;
    //    content += `   Property_Type: ${item.Property_Type}\n`;
    //    content += `   Budget: ${item.Budget}\n`;
    //    content += `   Area: ${item.Area}\n`;
    //    content += `   Description: ${item.Description}\n`;
    //    content += `   Property_Link: ${item.Property_Link}\n`;
    //    content += `   Type: ${item.Type}\n`;
    //    content += `   Contact: ${item.Mobile}\n`;
    //    content += `------------------------------------------\n`;
    //});
    //data.forEach((item, index) => {
    //    content += `   ID: ${item.ID}\n`;

    //    content += `   LicenseNumber: ${item.License_Number}\n`;
    //    content += `   Neighborhoods: ${item.Neighborhoods}\n`;
    //    content += `   Property_Type: ${item.Property_Type}\n`;
    //    content += `   Price: ${item.Price}\n`;
    //    content += `   Area: ${item.Area}\n`;
    //    content += `   Description: ${item.Description}\n`;
    //    content += `   Property_Link: ${item.Property_Link}\n`;
    //    content += `   Type: ${item.Type}\n`;
    //    content += `   Contact: ${item.Mobile}\n`;
    //    content += `------------------------------------------\n`;
    //});
    data.forEach((item, index) => {
        content += `   ID: ${item.ID}\n`;
        content += `   LicenseNumber: ${item.License_Number}\n`;
        content += `  Neighborhood: ${item.Neighborhoods}\n`;
        content += `   Property_Type: ${item.Property_Type}\n`;
        content += `   Price: ${item.Price}\n`;
        content += `   Area: ${item.Area}\n`;
        content += `   Description: ${item.Description}\n`;
        content += `   Property_Link: ${item.Property_Link}\n`;
        content += `   Type: ${item.Type}\n`;
        content += `   Contact: ${item.Mobile}\n`;
        content += `------------------------------------------\n`;
    });
    content += `------------------------------------------\n`;
    content += `------------------------------------------\n`;
    content += `--------------------from here ----------------------\n`;


    //data.forEach((item, index) => {
    //    content += `${index + 1}. [ITEM DETAILS]\n`;

    //    // هنا التعديل السحري: يمر على كل الخانات اللي سحبناها ويطبعها
    //    for (const [key, value] of Object.entries(item)) {
    //        content += `   ${key}: ${value}\n`;
    //    }

    //    content += `------------------------------------------\n`;
    //});

    fs.writeFileSync(logPath, content, 'utf8');
    //console.log(`[LOGGER] Log saved: ${logPath}`);
}

module.exports = {
    saveRequestsLog,
    saveOffersLog
};
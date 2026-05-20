const { chromium } = require('playwright');

async function saveSession() {
    const browser = await chromium.launch({ headless: false }); // لازم false عشان تشوف المتصفح وتسجل دخول
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto('https://dealapp.sa/ar/login'); // حط رابط تسجيل الدخول للموقع

    console.log('login to the account');

    // السكربت سينتظر دقيقتين حتى تعطيه وقت تسجل دخول براحتك
    await page.waitForTimeout(120000);

    // حفظ الجلسة في ملف json
    await context.storageState({ path: 'auth.json' });
    console.log('saved to auth.json!');

    await browser.close();
}
saveSession();
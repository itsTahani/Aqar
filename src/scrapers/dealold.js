const { chromium } = require('playwright');
const { loadConfig } = require('../config.js');
const { syncOffersToAirtable } = require('../airtable.js');
const { syncRequestsToAirtable } = require('../airtable.js');
const { findAndLinkMatches } = require('../airtable.js');
const { SetOfferMessage } = require('../airtable.js');
const { SetRequestMessage } = require('../airtable.js');
const { SetRequestFullMessage } = require('../airtable.js');

async function scrapeOfferDetails(page) {
    return await page.evaluate(() => {
        const getText = (selector) => document.querySelector(selector)?.innerText.trim() || 'N/A';
        const rawMobile = document.querySelector('a[href^="tel:"]')?.innerText.trim() || 'N/A';
        const waLink = rawMobile !== 'N/A' ? `https://wa.me/966${rawMobile.substring(1)}` : 'N/A';
        const location = getText('.typographyTextXsLd4Normal');
        const license = Array.from(document.querySelectorAll('.single-ad-preference-block'))
            .find(el => el.innerText.includes('رقم ترخيص الإعلان'))
            ?.querySelector('.ad-preference-value')?.innerText.trim() || 'N/A';

        return {
            ID: getText('.code-text').replace(/[^\d]/g, ''),
            Neighborhoods: getText('.typographyTextSmLd0Normal').replace('جدة, ', '').trim(),
            Status: 'Active',
            Price: getText('.typographyText2xlLd4Semibold').replace(/[^\d]/g, ''),
            Area: getText('.typographyTextSmLd3Semibold').replace(/[^\d]/g, ''),
            Advertiser: getText('.advertiser-name'),
            Property_Details: getText('.ad-details'),
            Property_Link: window.location.href,
            WhatsApp_Link: waLink,
            Mobile: rawMobile,
            Property_Type: getText('h1').replace(' للبيع', '').trim(),
            License_Number: license,
            location: location,
            Type: 'Offer'
        };
    });
}

// --- 2. دالة استخراج بيانات "الطلبات" ---
async function scrapeRequestDetails(page) {
    return await page.evaluate(() => {
        const getText = (selector) => document.querySelector(selector)?.innerText.trim() || 'N/A';
        const districtElements = Array.from(document.querySelectorAll('#request-districts .district'));
        const districtsList = districtElements.map(el => el.innerText.trim()).join(', ');

        return {
            ID: getText('.code-text').replace(/[^\d]/g, ''),
            Requested_Neighborhoods: districtsList,
            Status: 'Active',
            Property_Type: getText('h1').replace(/للبيع/g, '').replace(/مطلوب/g, '').trim(),
            Budget: getText('.typographyTextXlLd4Semibold'),
            Area: getText('#area-text').replace(/[^\d]/g, ''),
            Description: getText('.note-content-container'),
            Property_Link: window.location.href,
            Type: 'Request'
        };
    });
}

// --- 3. دالة جمع الروابط من الصفحات (Pagination) ---
async function collectAllLinks(page, target, maxPages, delay) {
    let allLinks = [];
    for (let i = 1; i <= maxPages; i++) {
        const connector = target.url.includes('?') ? '&' : '?';
        const pageUrl = `${target.url}${connector}page=${i}`;

        console.log(`[PAGINATION] Page ${i}/${maxPages}: ${pageUrl}`);
        try {
            await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.waitForTimeout(delay || 2000);

            const pageLinks = await page.evaluate(() =>
                Array.from(document.querySelectorAll('a[href*="-details/"]')).map(a => a.href)
            );
            console.log(`[PAGINATION] Found ${pageLinks.length} links on page ${i}`);
            if (pageLinks.length === 0) break;
            allLinks.push(...pageLinks);
        } catch (err) {
            console.error(`[ERROR] Page ${i} skip: ${err.message}`);
            break;
        }
    }
    return [...new Set(allLinks)];
}

// --- 4. معالجة "العروض" ---
async function processOffers(page, target, config) {
    console.log(`\n[OFFERS] Processing: ${target.city}`);
    const maxPages = config.scrapingOptions.maxPages || 1;
    const links = await collectAllLinks(page, target, maxPages, config.scrapingOptions.delayMs);
    const results = [];

    for (let i = 0; i < links.length; i++) {
        console.log(`[OFFER PROGRESS] ${i + 1}/${links.length}`);
        try {
            await page.goto(links[i], { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForTimeout(1500);
            const data = await scrapeOfferDetails(page);
            if (data) results.push(data);
        } catch (e) { console.warn(`[SKIP] Error on link: ${links[i]}`); }
    }

    if (results.length > 0) await syncOffersToAirtable(results);
}

// --- 5. معالجة "الطلبات" ---
async function processRequests(page, target, config) {
    console.log(`\n[REQUESTS] Processing: ${target.city}`);
    const maxPages = config.scrapingOptions.maxPages || 1;
    const links = await collectAllLinks(page, target, maxPages, config.scrapingOptions.delayMs);
    const results = [];

    for (let i = 0; i < links.length; i++) {
        console.log(`[REQUEST PROGRESS] ${i + 1}/${links.length}`);
        try {
            await page.goto(links[i], { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForTimeout(1500);
            const data = await scrapeRequestDetails(page);
            if (data) results.push(data);
        } catch (e) { console.warn(`[SKIP] Error on link: ${links[i]}`); }
    }

    if (results.length > 0) await syncRequestsToAirtable(results);
}

// --- 6. الفنكشن الرئيسية ---
// Update your function signature in deal.js
async function scrapeDeal(mode = 'both') {
    // ... existing logic for messages ...

    const config = loadConfig();
    const browser = await chromium.launch({ headless: config.scrapingOptions.headless });
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
    });

    for (const target of config.targets) {
        const page = await context.newPage();
        try {
            // Logic to filter based on user choice
            if (target.type === 'Requests' && (mode === 'both' || mode === 'requests')) {
                await processRequests(page, target, config);
            } else if (target.type === 'Offers' && (mode === 'both' || mode === 'offers')) {
                await processOffers(page, target, config);
            } else {
                console.log(`[SKIP] Skipping ${target.type} based on selected mode: ${mode}`);
            }
        } catch (err) {
            console.error(`[ERROR] Failed to process ${target.type}: ${err.message}`);
        } finally {
            await page.close();
        }
    }

    await browser.close();

    // Only run matching if we actually scraped or if it's a full run
    if (mode === 'both' || mode === 'requests') {
        console.log('\n[SYNC] Starting matching process...');
        await findAndLinkMatches();
    }

    console.log('\n[FINISH] Task completed successfully.');
}
//async function scrapeDeal() {
//    const config = loadConfig();
//    const browser = await chromium.launch({ headless: config.scrapingOptions.headless });
//    const context = await browser.newContext({
//        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
//    });

//    for (const target of config.targets) {
//        const page = await context.newPage();
//        try {
//            //if (target.type === 'Requests') await processRequests(page, target, config);

//             if (target.type === 'Requests') await processRequests(page, target, config);
//             else if (target.type === 'Offers') await processOffers(page, target, config);

//        } catch (err) {
//            console.error(`[ERROR] Failed to process ${target.type}: ${err.message}`);
//        } finally {
//            await page.close();
//        }
//    }
//    await browser.close();
//    console.log('\n[SYNC] Starting matching process...');
//    await findAndLinkMatches();
//    console.log('\n[FINISH] All tasks completed successfully.');
//}
module.exports = { scrapeDeal };


const fs = require('fs');
const { chromium } = require('playwright');
const { loadConfig } = require('../config.js');

// Importing Airtable functions (تمت إضافة الدوال الجديدة هنا)
const {
    syncOffersToAirtable,
    syncRequestsToAirtable,
    findAndLinkMatches,
    getLinksFromQueue,
    markQueueAsInactive
} = require('../airtable.js');

// Helper function for human-like randomized delays (in milliseconds)
const delay = (min, max) => new Promise(res => setTimeout(res, Math.floor(Math.random() * (max - min + 1)) + min));

// Helper function to create a pristine context and page instance
async function createFreshPage(browser) {
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        viewport: { width: 1366, height: 768 },
        locale: 'ar-SA,ar;q=0.9,en-US;q=0.8,en;q=0.7',
        timezoneId: 'Asia/Riyadh',
    });

    // Overwrite navigator.webdriver to bypass basic bot detection
    await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });

    const page = await context.newPage();
    return { context, page };
}

// --- 1. Extract Offer Details Function ---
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

// --- 2. Extract Request Details Function ---
async function scrapeRequestDetails(page) {
    return await page.evaluate(() => {
        const getText = (selector) => document.querySelector(selector)?.innerText.trim() || 'N/A';
        const districtElements = Array.from(document.querySelectorAll('#request-districts .district'));
        const districtsList = districtElements.map(el => el.innerText.trim()).join(', ');

        console.log('districtsList:', districtsList);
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

// --- 3. Process Offers (تم تحديثها لتستقبل الروابط الممررة مباشرة)
async function processOffers(browser, links, config) {
    console.log(`\n[OFFERS] Starting collection for ${links.length} links from Queue`);
    const results = [];

    if (links.length === 0) {
        console.log('[OFFERS] No Offer links found to process.');
        return;
    }

    // Open a fresh clean page context to extract detail pages
    let { context, page } = await createFreshPage(browser);

    for (let i = 0; i < links.length; i++) {
        // Hard reset session every 5 single product links for protection
        if (i > 0 && i % 5 === 0) {
            console.log(`[RESET] Cycling session instance during detail extraction at item ${i + 1}...`);
            await page.close();
            await context.close();
            await delay(4000, 8000);

            const newSession = await createFreshPage(browser);
            context = newSession.context;
            page = newSession.page;
        }

        console.log(`[OFFER PROGRESS] Extracting item details ${i + 1}/${links.length}`);
        try {
            await page.goto(links[i], { waitUntil: 'domcontentloaded', timeout: 30000 });
            await delay(10000, 18000); // Safe delay range for single item inspection

            const data = await scrapeOfferDetails(page);
            if (data) results.push(data);
        } catch (e) {
            console.warn(`[SKIP] Error processing detail link: ${links[i]}`);
        }
    }

    await page.close();
    await context.close();

    if (results.length > 0) {
        console.log(`[SYNC] Syncing ${results.length} offers to Airtable base...`);
        await syncOffersToAirtable(results);
    }
}

// --- 4. Process Requests (تم تحديثها لتستقبل الروابط الممررة مباشرة)
async function processRequests(browser, links, config) {
    console.log(`\n[REQUESTS] Starting collection for ${links.length} links from Queue`);
    const results = [];

    if (links.length === 0) {
        console.log('[REQUESTS] No Request links found to process.');
        return;
    }

    let { context, page } = await createFreshPage(browser);

    for (let i = 0; i < links.length; i++) {
        if (i > 0 && i % 5 === 0) {
            console.log(`[RESET] Cycling session instance during detail extraction at item ${i + 1}...`);
            await page.close();
            await context.close();
            await delay(4000, 8000);

            const newSession = await createFreshPage(browser);
            context = newSession.context;
            page = newSession.page;
        }

        console.log(`[REQUEST PROGRESS] Extracting item details ${i + 1}/${links.length}`);
        try {
            await page.goto(links[i], { waitUntil: 'domcontentloaded', timeout: 30000 });
            await delay(9000, 16000);
            console.log('scrape request details'); 
            const data = await scrapeRequestDetails(page);
            if (data) results.push(data);
        } catch (e) {
            console.warn(`[SKIP] Error processing detail link: ${links[i]}`);
        }
    }

    await page.close();
    await context.close();

    if (results.length > 0) {
        console.log(`[SYNC] Syncing ${results.length} requests to Airtable base...`);
        await syncRequestsToAirtable(results);
    }
}

// --- 5. Main Core Orchestrator Function (المحرك الرئيسي المحدث بالكامل)
async function scrapeDeal(mode = 'both') {
    const config = loadConfig();

    console.log('\n[QUEUE] Fetching Active links from ScrapeQueue...');
    const queueItems = await getLinksFromQueue();

    if (queueItems.length === 0) {
        console.log('⚠️ No Active links found in ScrapeQueue.');
        return;
    }

    const browser = await chromium.launch({
        headless: config.scrapingOptions.headless,
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox',
            '--disable-setuid-sandbox'
        ]
    });

    const processedIds = [];

    try {
        // معالجة حقل الطلبات (Requests)
        if (mode === 'both' || mode === 'requests') {
            const requests = queueItems.filter(item => item.type === 'Request');
            if (requests.length > 0) {
                const requestLinks = requests.map(item => item.link);
                await processRequests(browser, requestLinks, config);
                requests.forEach(item => processedIds.push(item.recordId));
            }
        }

        // معالجة حقل العروض (Offers)
        if (mode === 'both' || mode === 'offers') {
            const offers = queueItems.filter(item => item.type === 'Offer');
            if (offers.length > 0) {
                const offerLinks = offers.map(item => item.link);
                await processOffers(browser, offerLinks, config);
                offers.forEach(item => processedIds.push(item.recordId));
            }
        }
    } catch (err) {
        console.error(`[ERROR] Scraping failed: ${err.message}`);
    } finally {
        await browser.close();
    }

    // تحديث حالة السجلات المخلص منها إلى Inactive لمنع تكرار الكشط
    if (processedIds.length > 0) {
        console.log(`\n[QUEUE] Marking ${processedIds.length} processed records as Inactive...`);
        await markQueueAsInactive(processedIds);
    }

    // تشغيل محرك المطابقة في Airtable تلقائياً
    if (mode === 'both' || mode === 'requests') {
        console.log('\n[SYNC] Initiating backend matching engines inside Airtable...');
        await findAndLinkMatches();
    }

    console.log('\n[FINISH] Scraper task sequence completed successfully.');
}

module.exports = { scrapeDeal };
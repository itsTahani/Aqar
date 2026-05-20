const { scrapeDeal } = require('./scrapers/deal.js');
// تأكدي من استيراد كل الدوال اللي نحتاجها من ملف airtable.js
const {
    SetOfferMessage,
    SetRequestFullMessage,
    findAndLinkMatches,
    filterUnavailableOffers // الدالة الجديدة
} = require('./airtable.js');

const { chromium } = require('playwright');
const { loadConfig } = require('./config.js');
const readline = require('readline');

if (require.main === module) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    console.log("\n--- Real Estate Automation System 🏠 ---");
    console.log("1. Scrape EVERYTHING (Both Requests & Offers)");
    console.log("2. Scrape REQUESTS Only");
    console.log("3. Scrape OFFERS Only");
    console.log("4. Update Offer Messages in Airtable");
    console.log("5. Merge Request Full Messages in Airtable");
    console.log("6. Run Matching Engine (Link Records)");
    console.log("7. Clean Up: Filter & Delete Unavailable Offers");
    console.log("--------------------------------------");

    rl.question('Select operation (1-7): ', async (choice) => {
        try {
            switch (choice) {
                case '1':
                    console.log("🚀 Starting Full Scrape (Both)...");
                    await scrapeDeal('both');
                    break;
                case '2':
                    console.log("📥 Scraping Requests Only...");
                    await scrapeDeal('requests');
                    break;
                case '3':
                    console.log("🏠 Scraping Offers Only...");
                    await scrapeDeal('offers');
                    break;
                case '4':
                    console.log("📝 Updating Offer messages...");
                    await SetOfferMessage();
                    break;
                case '5':
                    console.log("📨 Merging Request full messages...");
                    await SetRequestFullMessage();
                    break;
                case '6':
                    console.log("🔗 Running matching engine...");
                    await findAndLinkMatches();
                    break;
                case '7':
                    console.log("🧹 Starting Cleanup Test...");
                    const config = loadConfig();
                    // Set headless: false to watch the browser work
                    const browser = await chromium.launch({ headless: false });
                    const context = await browser.newContext();
                    const page = await context.newPage();

                    await filterUnavailableOffers(page);

                    await browser.close();
                    break;
                default:
                    console.log("❌ Invalid choice. Please select a number from 1 to 7.");
            }
        } catch (err) {
            console.error("❌ Execution Error:", err.message);
        } finally {
            console.log("\n--- Process Finished ---");
            rl.close();
        }
    });
}
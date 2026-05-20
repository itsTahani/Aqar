const Airtable = require('airtable');
const { loadConfig } = require('./config.js');

const config = loadConfig();
const base = new Airtable({
    apiKey: config.airtable.apiKey
}).base(config.airtable.baseId);

async function getLinksFromQueue() {
    try {
        const records = await base('ScrapeQueue').select({
            filterByFormula: "{Status} = 'Active'",
            fields: ["Link", "Type"]
        }).all();

        return records.map(r => ({
            recordId: r.id,
            link: r.get("Link"),
            type: r.get("Type")
        })).filter(item => item.link);
    } catch (err) {
        console.error("🔴 Error fetching links from ScrapeQueue:", err.message);
        return [];
    }
}

async function markQueueAsInactive(recordIds) {
    if (!recordIds || recordIds.length === 0) return;
    try {
        const updates = recordIds.map(id => ({
            id: id,
            fields: { "Status": "Inactive" }
        }));

        for (let i = 0; i < updates.length; i += 10) {
            await base('ScrapeQueue').update(updates.slice(i, i + 10));
        }
        console.log(`[AIRTABLE] Updated ${recordIds.length} records to Inactive.`);
    } catch (err) {
        console.error("🔴 Error updating status to Inactive:", err.message);
    }
}

async function filterUnavailableOffers(page) {
    try {
        const records = await getActiveOffers();
        if (!records || records.length === 0) {
            console.log("[CLEANUP] No active offers found in the database to verify.");
            return;
        }

        console.log(`[CLEANUP] Starting verification for ${records.length} active offers...`);
        const recordsToDelete = [];

        for (const record of records) {
            const originalLink = record.link;
            if (!originalLink) continue;

            const normalizedOriginal = originalLink.split('?')[0].replace(/\/$/, "");

            try {
                console.log(`[CHECKING] Record: ${record.recordId} -> ${originalLink}`);
                await page.goto(originalLink, { waitUntil: 'domcontentloaded', timeout: 60000 });
                await page.waitForTimeout(4000);

                const finalUrl = page.url();
                const normalizedFinal = finalUrl.split('?')[0].replace(/\/$/, "");

                const hasUnavailableText = await page.evaluate(() => {
                    const content = document.body.innerText;
                    return content.includes('هذا العرض لم يعد متاحاً') || content.includes('العرض غير متوفر');
                });

                const hasUrlChanged = normalizedFinal !== normalizedOriginal;

                if (hasUrlChanged || hasUnavailableText) {
                    const reason = hasUrlChanged ? `URL changed to ${normalizedFinal}` : "Unavailable text found";
                    console.log(`[UNAVAILABLE] 🚩 ${record.recordId} - Reason: ${reason}`);
                    recordsToDelete.push(record.recordId);
                }

            } catch (err) {
                console.error(`[ERROR] Failed to verify record ${record.recordId}: ${err.message}`);
            }
        }

        if (recordsToDelete.length > 0) {
            console.log(`\n[DELETING] Executing deletion for ${recordsToDelete.length} records...`);
            for (let i = 0; i < recordsToDelete.length; i += 10) {
                const batch = recordsToDelete.slice(i, i + 10);
                await base('Offers').destroy(batch);
                console.log(`[SUCCESS] Deleted batch ${Math.floor(i / 10) + 1}`);
            }
        } else {
            console.log("\n[FINISH] Cleanup complete. No unavailable offers were found.");
        }

    } catch (err) {
        console.error("[CRITICAL CLEANUP ERROR]:", err.message);
    }
}

// --- 2. صياغة الرسالة الكاملة للطلبات المرتبطة ---
async function SetRequestFullMessage() {
    try {
        const requests = await base('Requests').select({
            filterByFormula: "NOT({العقارات} = '')",
            fields: ["الرسالة", "العقارات", "رقم الطلب"]
        }).all();

        if (requests.length === 0) {
            console.log("[INFO] No requests with linked offers found.");
            return;
        }

        const allOffers = await base('Offers').select({
            fields: ["تفاصيل", "ملخص التفاصيل"]
        }).all();

        const offersMap = new Map(allOffers.map(o => {
            const getFieldValue = (fieldName) => {
                const val = o.get(fieldName);
                if (!val) return "";
                if (Array.isArray(val)) {
                    return val.map(item => (typeof item === 'object' && item !== null) ? (item.name || item.value || JSON.stringify(item)) : String(item)).join(", ");
                }
                if (typeof val === 'object' && val !== null) return val.name || val.value || JSON.stringify(val);
                return String(val);
            };

            const tafaseel = getFieldValue("تفاصيل");
            const molakhas = getFieldValue("ملخص التفاصيل");
            return [o.id, `${tafaseel}\n${molakhas}`.trim()];
        }));

        const updates = requests.map((req) => {
            const linkedOfferIds = req.get("العقارات") || [];
            const requestMsg = req.get("الرسالة") || "";

            const mergedOffers = linkedOfferIds.map(id => {
                const combinedDetail = offersMap.get(id) || "";
                return combinedDetail.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
            }).filter(d => d).join("\n\n---\n\n");

            const finalMSG = `${requestMsg}\n\n${mergedOffers}\n\nوبالخدمة لو احتجت شيء آخر`;

            return {
                id: req.id,
                fields: { "تفاصيل العروض": finalMSG.trim() }
            };
        });

        for (let i = 0; i < updates.length; i += 10) {
            await base('Requests').update(updates.slice(i, i + 10));
        }
        console.log("[FINISH] All full messages updated.");
    } catch (err) {
        console.error("[AIRTABLE ERROR]:", err.message);
    }
}

// --- 3. صياغة تفاصيل العروض المبدئية ---
async function SetOfferMessage() {
    try {
        const records = await getActiveOffers();
        const updates = records.map(record => {
            const propertyType = record.propertyType || record.type || "";
            const neighborhood = record.neighborhood || "";
            const area = record.area || "";
            const price = record.price || "";
            const location = record.location || "";
            const summary = record.summary || "";

            const neighborhoodmsg = neighborhood ? ` في ${neighborhood}` : "";
            const areamsg = area ? `\nمساحتها: ${area}م²` : "";
            const pricemsg = price ? `\nمطلوب فيها: ${price.toLocaleString('en-US')}\n` : "";
            const locationmsg = (location && location !== "N/A") ? `\n وهذا موقعها: \n ${location}` : "";
            const detailsmsg = summary ? `\n  ${summary}` : "";

            const message = `${propertyType}${neighborhoodmsg}${areamsg}${pricemsg}${detailsmsg}${locationmsg}`;

            return {
                id: record.recordId,
                fields: { "تفاصيل": message.trim() }
            };
        });

        for (let i = 0; i < updates.length; i += 10) {
            await base('Offers').update(updates.slice(i, i + 10));
        }
        console.log("All offer records updated successfully!");
    } catch (err) {
        console.error("[AIRTABLE ERROR]:", err.message);
    }
}

// --- 4. صياغة رسائل الطلبات الأساسية ---
async function SetRequestMessage() {
    try {
        const records = await getActiveRequests();
        if (!records || records.length === 0) return;

        const updates = records.map(record => {
            const link = record.link || "";
            const message = `السلام عليكم ورحمة الله\n معكم تهاني الحربي (وسيط عقاري) \n بخصوص طلبكم هذا ${link} \n عندي مجموعة عقارات متوفرة وتناسب المواصفات اللي طلبتوها \n وفي الخدمة لو احتجتم شي آخر \n`;

            return {
                id: record.recordId,
                fields: { "الرسالة": message.trim() }
            };
        });

        for (let i = 0; i < updates.length; i += 10) {
            await base('Requests').update(updates.slice(i, i + 10));
        }
        console.log("All request records updated successfully!");
    } catch (err) {
        console.error("[AIRTABLE ERROR - Requests]:", err.message);
    }
}

// --- 5. دالة جلب الطلبات النشطة ---
async function getActiveRequests() {
    try {
        const records = await base('Requests').select({
            filterByFormula: "{الحالة} = 'Active'",
            fields: ["الأحياء المطلوبة", "المساحة", "الميزانية", "نوع العقار", "رابط الإعلان"]
        }).all();

        return records.map(r => ({
            recordId: r.id,
            neighborhoodsStr: String(r.get("الأحياء المطلوبة") || ""),
            area: Number(r.get("المساحة")) || 0,
            budget: Number(r.get("الميزانية")) || 0,
            type: r.get("نوع العقار"),
            link: r.get("رابط الإعلان")
        }));
    } catch (err) {
        console.error("[AIRTABLE] Error fetching active requests:", err.message);
        return [];
    }
}

// --- 6. دالة جلب العروض النشطة ---
async function getActiveOffers() {
    try {
        const records = await base('Offers').select({
            filterByFormula: "{الحالة} = 'Active'",
            fields: ["الأحياء", "المساحة", "السعر", "نوع العقار", "رابط العقار", "تدعم البنك؟", "رقم القطعة", "قابل للتفاوض؟", "الموقع", "ملخص التفاصيل"]
        }).all();

        return records.map(r => ({
            recordId: r.id,
            neighborhood: String(r.get("الأحياء") || ""),
            summary: r.get("ملخص التفاصيل")?.value || "",
            area: Number(r.get("المساحة")) || 0,
            price: Number(r.get("السعر")) || 0,
            type: r.get("نوع العقار"),
            link: r.get("رابط العقار"),
            SupportBank: r.get("تدعم البنك؟") || false,
            AqarNumber: r.get("رقم القطعة") || null,
            Negotiable: r.get("قابلة للتفاوض؟") || false,
            location: r.get("الموقع") || ""
        }));
    } catch (err) {
        console.error("[AIRTABLE] Error fetching active offers:", err.message);
        return [];
    }
}

// --- 7. محرك المطابقة الذكي ---
async function findAndLinkMatches() {
    try {
        console.log("[STEP 1] Fetching records...");
        const allOffersRecords = await getActiveOffers();
        const allRequestsRecords = await getActiveRequests();

        if (allOffersRecords.length > 0 && allRequestsRecords.length > 0) {
            const processedOffers = allOffersRecords.map(off => ({
                actualId: off.recordId,
                neighborhood: String(off.neighborhood || ""),
                price: Number(off.price) || 0,
                area: Number(off.area) || 0,
                type: String(off.type || "")
            }));

            const processedRequests = allRequestsRecords.map(req => ({
                actualId: req.recordId,
                neighborhoodsStr: String(req.neighborhoodsStr || ""),
                budget: Number(req.budget) || 0,
                area: Number(req.area) || 0,
                type: String(req.type || "")
            }));

            const requestsUpdates = new Map();
            const offersUpdates = new Map();

            processedRequests.forEach(req => {
                const matches = processedOffers.filter(off => {
                    const typeMatch = off.type === req.type;
                    const districtMatch = req.neighborhoodsStr.includes(off.neighborhood);

                    let budgetMatch = true;
                    if (req.budget > 0) {
                        const minBudget = req.budget * 0.85;
                        const maxBudget = req.budget * 1.15;
                        budgetMatch = off.price >= minBudget && off.price <= maxBudget;
                    }

                    const minArea = req.area * 0.8;
                    const maxArea = req.area * 1.2;
                    const areaMatch = off.area >= minArea && off.area <= maxArea;

                    return typeMatch && districtMatch && budgetMatch && areaMatch;
                });

                if (matches.length > 0) {
                    const newOfferIds = matches.map(m => m.actualId);
                    requestsUpdates.set(req.actualId, newOfferIds);

                    matches.forEach(m => {
                        if (!offersUpdates.has(m.actualId)) offersUpdates.set(m.actualId, new Set());
                        offersUpdates.get(m.actualId).add(req.actualId);
                    });
                }
            });

            if (requestsUpdates.size > 0) {
                const reqBatch = Array.from(requestsUpdates).map(([id, matches]) => ({
                    id: id, fields: { "العقارات": matches }
                }));
                for (let i = 0; i < reqBatch.length; i += 10) {
                    await base('Requests').update(reqBatch.slice(i, i + 10));
                }
            }

            if (offersUpdates.size > 0) {
                const offerBatch = Array.from(offersUpdates).map(([id, matchesSet]) => ({
                    id: id, fields: { "الطلبات": Array.from(matchesSet) }
                }));
                for (let i = 0; i < offerBatch.length; i += 10) {
                    await base('Offers').update(offerBatch.slice(i, i + 10));
                }
            }
            console.log("🎯 Matching Finished!");
        }
    } catch (err) {
        console.error("🔴 Matching Error:", err.message);
    }
}

// --- 8. مزامنة العروض المسحوبة من الموقع ---
async function syncOffersToAirtable(data) {
    if (!data || data.length === 0) return;
    try {
        const existingRecords = await base('Offers').select({ fields: ["رابط العقار"] }).all();
        const existingLinks = existingRecords.map(r => r.get("رابط العقار"));

        const newItems = data.filter(item => item && !existingLinks.includes(item.Property_Link));
        if (newItems.length === 0) return;

        const recordsToCreate = newItems.map(item => {
            const actualprice = Number(String(item.Price || '0').replace(/[^\d]/g, '')) || 0;
            const actualarea = Number(String(item.Area || '0').replace(/[^\d]/g, '')) || 0;

            const message = `${item.Property_Type} في ${item.Neighborhoods}\n مساحتها: ${actualarea} م²\nمطلوب فيها: ${actualprice.toLocaleString('en-US')}`;

            return {
                fields: {
                    "الأحياء": item.Neighborhoods,
                    "الحالة": "Active",
                    "السعر": actualprice, // نرسله كرقم نقي لـ Airtable ليتجنب الـ Reject
                    "المساحة": actualarea,
                    "تفاصيل العقار": item.Property_Details,
                    "رابط العقار": item.Property_Link,
                    "رقم الجوال": String(item.Mobile || ""),
                    "نوع العقار": item.Property_Type,
                    "الموقع": item.location,
                    "تفاصيل": message
                }
            };
        });

        for (let i = 0; i < recordsToCreate.length; i += 10) {
            await base('Offers').create(recordsToCreate.slice(i, i + 10), { typecast: true });
        }
    } catch (err) {
        console.error(`[AIRTABLE OFFERS ERROR]: ${err.message}`);
    }
}

// --- 9. مزامنة الطلبات المسحوبة من الموقع ---
async function syncRequestsToAirtable(data) {
    if (!data || data.length === 0) return;
    try {
        const existingRecords = await base('Requests').select({ fields: ["رقم الطلب"] }).all();
        const existingIDs = existingRecords.map(r => String(r.get("رقم الطلب")));

        const newItems = data.filter(item => item && !existingIDs.includes(String(item.ID)));
        if (newItems.length === 0) return;

        const records = newItems.map(item => {
            const cleanBudget = String(item.Budget || '0').replace(/[^\d]/g, '');
            const cleanArea = String(item.Area || '0').replace(/[^\d]/g, '');
            const message = `السلام عليكم ورحمة الله\n معكم تهاني الحربي (وسيط عقاري) \n بخصوص طلبكم هذا ${item.Property_Link} \n عندي عقارات متوفرة وتناسب المواصفات اللي طلبتوها \n وفي الخدمة لو احتجتم شي آخر \n`;

            return {
                fields: {
                    "رقم الطلب": String(item.ID || ""),
                    "الأحياء المطلوبة": item.Requested_Neighborhoods ? item.Requested_Neighborhoods.split(', ') : [],
                    "نوع العقار": item.Property_Type || "غير محدد",
                    "الميزانية": Number(cleanBudget) || 0,
                    "المساحة": Number(cleanArea) || 0,
                    "ملاحظات": item.Description || "N/A",
                    "رابط الإعلان": item.Property_Link || "",
                    "رقم الجوال": String(item.Mobile || ""),
                    "الحالة": item.Status || "Active",
                    "الرسالة": message
                }
            };
        });

        for (let i = 0; i < records.length; i += 10) {
            await base('Requests').create(records.slice(i, i + 10), { typecast: true });
        }
    } catch (err) {
        console.error(`[AIRTABLE REQUESTS ERROR]: ${err.message}`);
    }
}

module.exports = {
    syncOffersToAirtable,
    syncRequestsToAirtable,
    findAndLinkMatches,
    SetOfferMessage,
    SetRequestMessage,
    SetRequestFullMessage,
    filterUnavailableOffers,
    getLinksFromQueue,
    markQueueAsInactive
};
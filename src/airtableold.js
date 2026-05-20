const Airtable = require('airtable');
const { loadConfig } = require('./config.js');

const config = loadConfig();
const base = new Airtable({
    apiKey: config.airtable.apiKey
}).base(config.airtable.baseId);
async function filterUnavailableOffers(page) {
    try {
        // 1. Fetch all currently active offers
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

            // Normalize the original link (remove query params and trailing slashes)
            const normalizedOriginal = originalLink.split('?')[0].replace(/\/$/, "");

            try {
                console.log(`[CHECKING] Record: ${record.recordId} -> ${originalLink}`);

                // 2. Navigate to the offer link
                // We use 'domcontentloaded' for speed, then wait for redirects manually
                await page.goto(originalLink, { waitUntil: 'domcontentloaded', timeout: 60000 });

                // 3. Dynamic Observation
                // We wait for 4 seconds to allow the site's internal logic to trigger a redirect
                await page.waitForTimeout(4000);

                const finalUrl = page.url();
                const normalizedFinal = finalUrl.split('?')[0].replace(/\/$/, "");

                // 4. Secondary Safety: Check page content for "expired" keywords
                const hasUnavailableText = await page.evaluate(() => {
                    const content = document.body.innerText;
                    return content.includes('هذا العرض لم يعد متاحاً') ||
                        content.includes('العرض غير متوفر');
                });

                // 5. Decision Logic: If URL changed OR specific error text appeared
                const hasUrlChanged = normalizedFinal !== normalizedOriginal;

                if (hasUrlChanged || hasUnavailableText) {
                    const reason = hasUrlChanged ? `URL changed to ${normalizedFinal}` : "Unavailable text found";
                    console.log(`[UNAVAILABLE] 🚩 ${record.recordId} - Reason: ${reason}`);
                    recordsToDelete.push(record.recordId);
                }

            } catch (err) {
                console.error(`[ERROR] Failed to verify record ${record.recordId}: ${err.message}`);
                // We don't push to delete if the page fails to load due to a network error
            }
        }

        // 6. Batch Deletion (Airtable limit: 10 per request)
        if (recordsToDelete.length > 0) {
            console.log(`\n[DELETING] Executing deletion for ${recordsToDelete.length} records...`);

            for (let i = 0; i < recordsToDelete.length; i += 10) {
                const batch = recordsToDelete.slice(i, i + 10);
                await base('Offers').destroy(batch);
                console.log(`[SUCCESS] Deleted batch ${Math.floor(i / 10) + 1} of ${Math.ceil(recordsToDelete.length / 10)}`);
            }
        } else {
            console.log("\n[FINISH] Cleanup complete. No unavailable offers were found.");
        }

    } catch (err) {
        console.error("[CRITICAL CLEANUP ERROR]:", err.message);
    }
}
//7434

async function SetRequestFullMessage() {
    try {
        // 1. جلب الطلبات اللي مرتبطة بعقارات فقط
        const requests = await base('Requests').select({
            filterByFormula: "NOT({العقارات} = '')",
            fields: ["الرسالة", "العقارات", "رقم الطلب"]
        }).all();

        if (requests.length === 0) {
            console.log("[INFO] No requests with linked offers found.");
            return;
        }

        console.log(`[STEP 1] Found ${requests.length} requests with links.`);

        // 2. جلب جميع العروض وبناء خريطة بيانات (Map)
        const allOffers = await base('Offers').select({
            fields: ["تفاصيل", "ملخص التفاصيل"]
        }).all();

        const offersMap = new Map(allOffers.map(o => {
            // دالة داخلية لمعالجة أنواع الحقول المختلفة (Lookup, Rich Text, etc.)
            const getFieldValue = (fieldName) => {
                const val = o.get(fieldName);
                if (!val) return "";

                // معالجة المصفوفات (مثل حقول الـ Lookup)
                if (Array.isArray(val)) {
                    return val.map(item => {
                        if (typeof item === 'object' && item !== null) {
                            return item.name || item.value || JSON.stringify(item);
                        }
                        return String(item);
                    }).join(", ");
                }

                // معالجة الكائنات المفردة
                if (typeof val === 'object' && val !== null) {
                    return val.name || val.value || JSON.stringify(val);
                }

                return String(val);
            };

            const tafaseel = getFieldValue("تفاصيل");
            const molakhas = getFieldValue("ملخص التفاصيل");

            // دمج الحقلين معاً لكل عرض
            const combined = `${tafaseel}\n${molakhas}`.trim();
            return [o.id, combined];
        }));

        // 3. تجهيز مصفوفة التحديثات لجدول الطلبات
        const updates = requests.map((req) => {
            const linkedOfferIds = req.get("العقارات") || [];
            const requestMsg = req.get("الرسالة") || "";

            const mergedOffers = linkedOfferIds.map(id => {
                const combinedDetail = offersMap.get(id) || "";
                // تنسيق الأرقام بفاصلة الآلاف (مثل: 1,000,000)
                return combinedDetail.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
            }).filter(d => d).join("\n\n---\n\n");

            // بناء الرسالة النهائية
            const finalMSG = `${requestMsg}\n\n${mergedOffers}\n\nوبالخدمة لو احتجت شيء آخر`;

            return {
                id: req.id,
                fields: {
                    "تفاصيل العروض": finalMSG.trim()
                }
            };
        });

        console.log(`[STEP 2] Prepared updates for ${updates.length} records.`);

        // 4. التحديث الفعلي بنظام الدفعات (Airtable limit: 10 per request)
        for (let i = 0; i < updates.length; i += 10) {
            const batch = updates.slice(i, i + 10);
            await base('Requests').update(batch);
            console.log(`[SUCCESS] Updated batch ${Math.floor(i / 10) + 1} successfully.`);
        }

        console.log("[FINISH] All updates completed.");

    } catch (err) {
        console.error("[AIRTABLE ERROR]:", err.message);
    }
}
async function SetOfferMessage() {
    try {
        const records = await getActiveOffers();

        console.log(`[INFO] Found ${records.length} records to update.`);
        const updates = records.map(record => {


            // الوصول للبيانات مباشرة لأنها Objects عادية
            const propertyType = record.propertyType || record.Property_Type || "";
            const neighborhood = record.neighborhood || record.Neighborhoods || "";
            const area = record.area || record.Area || "";
            const price = record.price || record.Price || "";
            const location = record.location || record.Location || "";
            const SupportBank = record.SupportBank;
            const AqarNumber = record.AqarNumber;
            const Negotiable = record.Negotiable;
            const details = record.details;
            const summary = record.summary;
            //msg content
            //تدعم البنك
            const SupportBankmsg = SupportBank ? "\n تدعم البنك" : "";
            //قابله للتفاوض
            const Negotiablemsg = Negotiable ? "\n قابلة للتفاوض" : "";
            //الحي
            const neighborhoodmsg = neighborhood ? ` في ${neighborhood}` : "";
            //المساحة
            const areamsg = area ? `\nمساحتها: ${area}م²` : "";
            //السعر 
            const pricemsg = price ? `\nمطلوب فيها: ${price}\n` : "";
            //الموقع
            const locationmsg = (location && location !== "N/A") ? `\n وهذا موقعها: \n ${location}` : "";
            //رقم القطعة
            const AqarNumbermsg = AqarNumber ? `\n رقم القطعة ${AqarNumber}` : "";
            //مكوناتها
            const detailsmsg = summary ? `\n  ${summary}` : "";
            /*${SupportBankmsg}${Negotiablemsg} ${AqarNumbermsg}*/
            const message = `${propertyType}${neighborhoodmsg}${areamsg}${pricemsg}${detailsmsg}${locationmsg}`;
            //console.log('propertyType', propertyType, 'neighborhood', neighborhoodmsg, 'area', areamsg, 'price', pricemsg, 'detailsmsg', detailsmsg, 'locationmsg', locationmsg);

            return {
                id: record.recordId || record.id, // استخدام المعرف المتاح
                fields: {
                    "تفاصيل": message.trim()
                }
            };
        });

        // 2. تحديث السجلات بنظام الدفعات (10 سجلات كل مرة)
        for (let i = 0; i < updates.length; i += 10) {
            const batch = updates.slice(i, i + 10);
            await base('Offers').update(batch);
            console.log(`[SUCCESS] Updated batch ${Math.floor(i / 10) + 1}`);
        }

        console.log("All records updated successfully!");

    } catch (err) {
        console.error("[AIRTABLE ERROR]:", err.message);
    }
}

async function SetRequestMessage() {
    try {
        // 1. جلب الطلبات النشطة (تأكدي من وجود await)
        const records = await getActiveRequests();

        if (!records || records.length === 0) {
            console.log("[INFO] No request records found to update.");
            return;
        }

        console.log(`[INFO] Found ${records.length} records to update.`);

        // 2. تجهيز مصفوفة التحديثات
        const updates = records.map(record => {
            // استخراج البيانات مع الحفاظ على مسميات الحقول عندك
            const propertyType = record.propertyType || record.Property_Type || record.type || "";
            const neighborhoods = record.neighborhoodsStr || record.Neighborhoods || "";
            const area = record.area || record.Area || "";
            const budget = record.budget || record.Price || "";
            const link = record.link || record.Property_Link || ""; // تصحيح المسمى للرابط

            // صياغة الرسالة (تم تصحيح 'item' إلى 'record' أو المتغير المناسب)
            const message = `
             السلام عليكم ورحمة الله\n معك تهاني الحربي (وسيط عقاري) \n بخصوص طلبك هذا ${link} \n عندي مجموعة عقارات متوفرة وتناسب المواصفات اللي طلبتها  \n وفي الخدمة لو احتجت شي آخر \n`;

            return {
                id: record.recordId || record.id,
                fields: {
                    "الرسالة": message.trim()
                }
            };
        });

        // 3. تحديث السجلات بنظام الدفعات (Batches) لضمان عدم الحظر
        for (let i = 0; i < updates.length; i += 10) {
            const batch = updates.slice(i, i + 10);

            // التأكد من اسم الجدول 'Requests'
            await base('Requests').update(batch);

            console.log(`[SUCCESS] Updated batch ${Math.floor(i / 10) + 1} for Requests.`);
        }

        console.log("All request records updated successfully!");

    } catch (err) {
        console.error("[AIRTABLE ERROR - Requests]:", err.message);
    }
}

// --- 1. دالة جلب الطلبات النشطة فقط ---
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
async function getActiveOffers() {
    try {
        const records = await base('Offers').select({
            // نجلب فقط العروض النشطة
            filterByFormula: "{الحالة} = 'Active'",
            // نحدد الحقول اللي نحتاجها فقط للمقارنة (تأكدي من مطابقة الأسماء في Airtable)
            fields: ["الأحياء", "المساحة", "السعر", "نوع العقار", "رابط العقار", "تدعم البنك؟", "رقم القطعة", "قابل للتفاوض؟", "الموقع", "ملخص التفاصيل"]
        }).all();

        console.log(`[AIRTABLE] Fetched ${records.length} active offers.`);
        return records.map(r => ({
            recordId: r.id,
            // بما أن الأحياء في العروض غالباً تكون حقل واحد (Lookup أو Single Select)
            neighborhood: String(r.get("الأحياء") || ""),
            summary: r.get("ملخص التفاصيل")?.value || "",
            area: Number(r.get("المساحة")) || 0,
            price: Number(r.get("السعر")) || 0,
            type: r.get("نوع العقار"),
            details: r.get("تفاصيل العقار"),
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
async function findAndLinkMatches() {
    try {
        console.log("[STEP 1] Fetching records...");

        const allOffersRecords = await getActiveOffers();
        const allRequestsRecords = await getActiveRequests();

        if (allOffersRecords.length > 0 && allRequestsRecords.length > 0) {

            const processedOffers = allOffersRecords.map(off => ({
                actualId: off.id || off.recordId,
                neighborhood: String(off.neighborhood || ""),
                price: Number(off.price) || 0,
                area: Number(off.area) || 0,
                type: String(off.type || ""),
                existingRequests: off.existingRequests || []
            }));

            const processedRequests = allRequestsRecords.map(req => ({
                actualId: req.id || req.recordId,
                neighborhoodsStr: String(req.neighborhoodsStr || ""),
                budget: Number(req.budget || req.price) || 0,
                area: Number(req.area) || 0,
                type: String(req.type || ""),
                existingOffers: req.existingOffers || []
            }));

            const requestsUpdates = new Map();
            const offersUpdates = new Map();

            // 2. محرك المطابقة
            processedRequests.forEach(req => {
                const matches = processedOffers.filter(off => {
                    // 1. مطابقة النوع والحي
                    const typeMatch = off.type === req.type;
                    const districtMatch = req.neighborhoodsStr.includes(off.neighborhood);

                    // 2. مطابقة الميزانية (تعديل: تجاهل المقارنة إذا كانت الميزانية 0)
                    let budgetMatch = true; // الافتراضي هو النجاح إذا لم تتوفر ميزانية
                    if (req.budget > 0) {
                        const minBudget = req.budget * 0.85;
                        const maxBudget = req.budget * 1.15;
                        budgetMatch = off.price >= minBudget && off.price <= maxBudget;
                    }

                    //    minBudget budget maxBudget

                    // 3. مطابقة المساحة (±20% مرونة)
                    const minArea = req.area * 0.8;
                    const maxArea = req.area * 1.2;
                    const areaMatch = off.area >= minArea && off.area <= maxArea;
                    if (typeMatch && districtMatch && budgetMatch && areaMatch)
                        return typeMatch && districtMatch && budgetMatch && areaMatch;
                    else return false;
                });

                if (matches.length > 0) {
                    const newOfferIds = matches.map(m => m.actualId);
                    const combinedOffers = [...new Set([...req.existingOffers, ...newOfferIds])].filter(id => id);
                    requestsUpdates.set(req.actualId, combinedOffers);

                    matches.forEach(m => {
                        if (!offersUpdates.has(m.actualId)) {
                            offersUpdates.set(m.actualId, new Set(m.existingRequests));
                        }
                        offersUpdates.get(m.actualId).add(req.actualId);
                    });
                }
            });

            // 3. التحديث في Airtable
            if (requestsUpdates.size > 0) {
                const reqBatch = Array.from(requestsUpdates).map(([id, matches]) => ({
                    id: id,
                    fields: { "العقارات": matches }
                }));

                for (let i = 0; i < reqBatch.length; i += 10) {
                    await base('Requests').update(reqBatch.slice(i, i + 10));
                    console.log(`[LINKED] Requests batch updated.`);
                }
            }

            if (offersUpdates.size > 0) {
                const offerBatch = Array.from(offersUpdates).map(([id, matchesSet]) => ({
                    id: id,
                    fields: { "الطلبات": Array.from(matchesSet) }
                }));

                for (let i = 0; i < offerBatch.length; i += 10) {
                    await base('Offers').update(offerBatch.slice(i, i + 10));
                    console.log(`[LINKED] Offers batch updated.`);
                }
            }

            console.log("🎯 Finished!");

        } else {
            console.log("ℹ️ No data.");
        }
    } catch (err) {
        console.error("🔴 Error:", err.message);
    }
}

// --- 4. مزامنة العروض الجديدة ---
//async function syncOffersToAirtable(data) {
//    if (!data || data.length === 0) return;

//    try {
//        const existingRecords = await base('Offers').select({ fields: ["رابط العقار"] }).all();
//        const existingLinks = existingRecords.map(r => r.get("رابط العقار"));

//        const newItems = data.filter(item => item && !existingLinks.includes(item.Property_Link));

//        if (newItems.length === 0) {
//            console.log("[AIRTABLE] Offers already exist. No new records added.");
//            return;
//        }
//        const records = newItems.map(item => {
//            const cleanBudget = String(item.Budget || '0').replace(/[^\d]/g, '');
//            const cleanArea = String(item.Area || '0').replace(/[^\d]/g, '');

//            const records = newItems.map(item => {
//                const message = `${item.Property_Type} في ${item.Neighborhoods}\n مساحتها: ${Number(String(item.Area || '0').replace(/[^\d]/g, '')) || 0} م²\nمطلوب فيها: ${Number(Number(String(item.Price || '0').replace(/[^\d]/g, '')) || 0)}\nوهذا موقعها:\n`;
//                /*${item.location}*/

//                return {
//                    fields: {
//                        "الأحياء": item.Neighborhoods ? [item.Neighborhoods] : undefined,
//                        "الحالة": "Active",
//                        "السعر": Number(String(item.Price || '0').replace(/[^\d]/g, '')) || 0,
//                        "المساحة": Number(String(item.Area || '0').replace(/[^\d]/g, '')) || 0,
//                        "المعلن": item.Advertiser,
//                        "تفاصيل العقار": item.Property_Details,
//                        "رابط العقار": item.Property_Link,
//                        "رقم الجوال": String(item.Mobile || ""),
//                        "نوع العقار": item.Property_Type,
//                        /*"الموقع": item.location,*/
//                        "تفاصيل": message
//                    }
//                }
//            });

//        });


//        for (let i = 0; i < records.length; i += 10) {
//            await base('Offers').create(records.slice(i, i + 10), { typecast: true });
//        }

//        console.log(`[SUCCESS] Added ${records.length} new offers. Starting link process...`);
//        //await linkAllMatches();

//    } catch (err) {
//        console.error(`[AIRTABLE OFFERS ERROR]: ${err.message}`);
//    }
//}
async function syncOffersToAirtable(data) {
    if (!data || data.length === 0) return;

    try {
        const existingRecords = await base('Offers').select({ fields: ["رابط العقار"] }).all();
        const existingLinks = existingRecords.map(r => r.get("رابط العقار"));

        const newItems = data.filter(item => item && !existingLinks.includes(item.Property_Link));

        if (newItems.length === 0) {
            console.log("[AIRTABLE] Offers already exist. No new records added.");
            return;
        }

        // تحويل البيانات لتنسيق Airtable الصحيح
        const recordsToCreate = newItems.map(item => {
            const actualprice = Number(String(item.Price || '0').replace(/[^\d]/g, '')) || 0;
            const actualarea = Number(String(item.Area || '0').replace(/[^\d]/g, '')) || 0;

            const price = actualprice.toLocaleString('en-US');
            const area = actualarea.toLocaleString('en-US');
            // صياغة الرسالة اللي طلبناها
            const message = `${item.Property_Type} في ${item.Neighborhoods}\n مساحتها: ${area} م²\nمطلوب فيها: ${price}}`;
            //\nوهذا موقعها:\n${item.location || ''


            return {
                fields: {
                    "الأحياء": item.Neighborhoods, // إذا كان الحقل في ايرتابل نص وليس Link
                    "الحالة": "Active",
                    "السعر": price,
                    "المساحة": area,
                    //"المعلن": item.Advertiser,
                    "تفاصيل العقار": item.Property_Details,
                    "رابط العقار": item.Property_Link,
                    "رقم الجوال": String(item.Mobile || ""),
                    "نوع العقار": item.Property_Type,
                    "الموقع": item.location,
                    "تفاصيل": message
                }
            };
        });

        // إرسال البيانات على دفعات (كل دفعة 10 سجلات)
        for (let i = 0; i < recordsToCreate.length; i += 10) {
            const batch = recordsToCreate.slice(i, i + 10);
            await base('Offers').create(batch, { typecast: true });
            console.log(`[OFFER PROGRESS] ${i + batch.length}/${recordsToCreate.length}`);
        }

        console.log(`[SUCCESS] Added ${recordsToCreate.length} new offers.`);

    } catch (err) {
        // هنا بيطبع لك الخطأ بالتفصيل لو صار شي عشان نعرف وين المشكلة بالضبط
        console.error(`[AIRTABLE OFFERS ERROR]: ${err.message}`);
    }
}

// --- 5. مزامنة الطلبات الجديدة ---
async function syncRequestsToAirtable(data) {
    if (!data || data.length === 0) return;

    try {
        const existingRecords = await base('Requests').select({ fields: ["رقم الطلب"] }).all();
        const existingIDs = existingRecords.map(r => String(r.get("رقم الطلب")));

        const newItems = data.filter(item => item && !existingIDs.includes(String(item.ID)));

        if (newItems.length === 0) {
            console.log("[AIRTABLE] Requests already exist.");
            return;
        }

        const records = newItems.map(item => {
            const cleanBudget = String(item.Budget || '0').replace(/[^\d]/g, '');
            const cleanArea = String(item.Area || '0').replace(/[^\d]/g, '');
            const message = `
             السلام عليكم ورحمة الله\n معك تهاني الحربي (وسيط عقاري) \n بخصوص طلبك هذا ${item.Property_Link} \n عندي عقارات متوفرة وتناسب المواصفات اللي طلبتها  \n وفي الخدمة لو احتجت شي آخر \n`;


            return {
                fields: {
                    "رقم الطلب": String(item.ID || ""),
                    "الأحياء المطلوبة": item.Requested_Neighborhoods ? item.Requested_Neighborhoods.split(', ') : [],
                    "نوع العقار": item.Property_Type || "غير محدد",
                    "الميزانية": Number(cleanBudget) || 0,
                    "المساحة": Number(cleanArea) || 0,
                    "ملاحظات": item.Description || "N/A",
                    "رابط الإعلان": item.Property_Link || "",
                    "رقم الجوال": String(item.Mobile || item.Contact || ""),
                    "الحالة": item.Status || "Active",
                    "الرسالة": message
                }
            };
        });

        for (let i = 0; i < records.length; i += 10) {
            await base('Requests').create(records.slice(i, i + 10), { typecast: true });
        }

        console.log(`[SUCCESS] Added ${records.length} new requests. Starting link process...`);
        //await linkAllMatches();

    } catch (err) {
        console.error(`[AIRTABLE REQUESTS ERROR]: ${err.message}`);
    }
}

module.exports = { syncOffersToAirtable, syncRequestsToAirtable, findAndLinkMatches, SetOfferMessage, SetRequestMessage, SetRequestFullMessage, filterUnavailableOffers };
import { getStore } from "@netlify/blobs";

const COMPANIES = new Array(
  {
    id: "SNCK",
    name: "SnackCorp",
    emoji: "🍿",
    basePrice: 12,
    periodMins: 40,
    phase: 0,
    upNews: "Launched Mega Sour Gummies — recess demand surging!",
    downNews: "Cafeteria restocked apples — snack hype cooling off."
  },
  {
    id: "PNCL",
    name: "PencilWorks",
    emoji: "✏️",
    basePrice: 8,
    periodMins: 55,
    phase: 1.5,
    upNews: "Released scented eraser caps — selling out fast!",
    downNews: "Batch of erasers smudged — buyers waiting for v2."
  },
  {
    id: "PIXL",
    name: "PixelArcade",
    emoji: "🕹️",
    basePrice: 20,
    periodMins: 70,
    phase: 3.1,
    upNews: "Dropped a new multiplayer boss mode — players hooked!",
    downNews: "Server maintenance slowed down weekend tournaments."
  },
  {
    id: "FIZY",
    name: "FizzyDrinks",
    emoji: "🥤",
    basePrice: 15,
    periodMins: 50,
    phase: 4.4,
    upNews: "Invented Color-Changing Berry Fizz — trending everywhere!",
    downNews: "Too much foam in test cans — tweaking the recipe."
  },
  {
    id: "HOVR",
    name: "HoverSneaks",
    emoji: "👟",
    basePrice: 25,
    periodMins: 85,
    phase: 2.2,
    upNews: "Unveiled glow-in-the-dark soles — orders climbing!",
    downNews: "Neon lace shipment delayed until next cycle."
  }
);

function getMarketSnapshot() {
  const nowMins = Math.floor(Date.now() / 60000);
  const step = Math.floor(nowMins / 10);
  const prevStep = step - 1;

  return COMPANIES.map((c) => {
    const angleNow = ((step * 10) / c.periodMins) * Math.PI * 2 + c.phase;
    const anglePrev = ((prevStep * 10) / c.periodMins) * Math.PI * 2 + c.phase;

    const priceNow = Math.max(2, Math.round(c.basePrice + Math.sin(angleNow) * (c.basePrice * 0.45)));
    const pricePrev = Math.max(2, Math.round(c.basePrice + Math.sin(anglePrev) * (c.basePrice * 0.45)));
    const slope = Math.cos(angleNow);
    const trendingUp = slope >= 0;

    return {
      id: c.id,
      name: c.name,
      emoji: c.emoji,
      price: priceNow,
      diff: priceNow - pricePrev,
      trendingUp,
      news: trendingUp ? c.upNews : c.downNews
    };
  });
}

function breakIntoBills(amount, pref) {
  const bills = new Array();
  let rem = amount;
  let denoms = new Array(20, 10, 5, 1);
  if (pref === "5") denoms = new Array(5, 1);
  if (pref === "1") denoms = new Array(1);

  for (const d of denoms) {
    while (rem >= d) {
      bills.push(d);
      rem -= d;
    }
  }
  return bills;
}

function applyPassiveIncome(studentObj) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();
  if (!studentObj.lastDailyClaim) {
    studentObj.lastDailyClaim = now;
    return 0;
  }
  const elapsed = now - studentObj.lastDailyClaim;
  const daysPassed = Math.floor(elapsed / DAY_MS);
  if (daysPassed >= 1) {
    const earned = daysPassed * 5;
    studentObj.balance += earned;
    studentObj.lastDailyClaim += daysPassed * DAY_MS;
    return earned;
  }
  return 0;
}

export default async (req) => {
  const store = getStore({ name: "school-bank", consistency: "strong" });
  const body = await req.json().catch(() => ({}));
  const { action } = body;

  let bank = await store.get("state", { type: "json" });
  if (!bank) {
    bank = { nextSerial: 1, students: {}, bills: {}, devices: {} };
  }
  if (!bank.devices) bank.devices = {};

  const market = getMarketSnapshot();

  if (action === "status") {
    const recentBills = Object.values(bank.bills).slice(-50).reverse();
    const lockedUser = body.deviceId ? bank.devices[body.deviceId] || null : null;
    return Response.json({ nextSerial: bank.nextSerial, bills: recentBills, market, lockedUser });
  }

  if (action === "login") {
    const { username, deviceId } = body;
    if (!username) return Response.json({ error: "Username required" });
    if (!deviceId) return Response.json({ error: "Device verification failed." });

    // Enforce 1 account per device
    const boundUser = bank.devices[deviceId];
    if (boundUser && boundUser !== username) {
      return Response.json({
        error: `This device is already locked to "${boundUser}". Only 1 account is allowed per device!`
      });
    }

    if (typeof bank.students[username] === "number") {
      bank.students[username] = {
        balance: bank.students[username],
        lastDailyClaim: Date.now(),
        portfolio: {},
        deviceId
      };
    }

    if (!bank.students[username]) {
      bank.students[username] = {
        balance: 100,
        lastDailyClaim: Date.now(),
        portfolio: {},
        deviceId
      };
    }

    // Lock device to this username
    bank.devices[deviceId] = username;

    const stu = bank.students[username];
    if (!stu.portfolio) stu.portfolio = {};
    const passiveEarned = applyPassiveIncome(stu);
    await store.setJSON("state", bank);

    const nextDropMs = stu.lastDailyClaim + 24 * 60 * 60 * 1000;
    return Response.json({
      username,
      balance: stu.balance,
      portfolio: stu.portfolio,
      passiveEarned,
      nextDropMs,
      market
    });
  }

  if (action === "buyStock") {
    const { username, companyId } = body;
    const stu = bank.students[username];
    if (!stu) return Response.json({ error: "Load your username first!" });

    const stock = market.find((m) => m.id === companyId);
    if (!stock) return Response.json({ error: "Company not found." });
    if (stu.balance < stock.price) return Response.json({ error: "Not enough cash to buy 1 share!" });

    stu.balance -= stock.price;
    if (!stu.portfolio) stu.portfolio = {};
    stu.portfolio[companyId] = (stu.portfolio[companyId] || 0) + 1;

    await store.setJSON("state", bank);
    return Response.json({ balance: stu.balance, portfolio: stu.portfolio, market });
  }

  if (action === "sellStock") {
    const { username, companyId } = body;
    const stu = bank.students[username];
    if (!stu) return Response.json({ error: "Load your username first!" });

    const owned = (stu.portfolio && stu.portfolio[companyId]) || 0;
    if (owned < 1) return Response.json({ error: "You don't own any shares of this company!" });

    const stock = market.find((m) => m.id === companyId);
    stu.portfolio[companyId] = owned - 1;
    stu.balance += stock.price;

    await store.setJSON("state", bank);
    return Response.json({ balance: stu.balance, portfolio: stu.portfolio, market });
  }

  if (action === "cashout") {
    const { username, amount, pref } = body;
    const stu = bank.students[username];
    if (!stu) return Response.json({ error: "Load your username first!" });
    if (amount < 1 || stu.balance < amount) {
      return Response.json({ error: "Insufficient cash balance!" });
    }

    const denominations = breakIntoBills(amount, pref);
    const issuedBills = new Array();

    for (const val of denominations) {
      const serial = String(bank.nextSerial++).padStart(4, "0");
      const bill = {
        serial,
        value: val,
        owner: username,
        status: "ISSUED"
      };
      bank.bills[serial] = bill;
      issuedBills.push(bill);
    }

    stu.balance -= amount;
    await store.setJSON("state", bank);

    return Response.json({
      balance: stu.balance,
      issuedBills
    });
  }

  if (action === "verify") {
    const { code } = body;
    return Response.json({ bill: bank.bills[code] || null });
  }

  return Response.json({ error: "Unknown action" });
};

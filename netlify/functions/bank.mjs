import { getStore } from "@netlify/blobs";

const SHOPKEEPER_PIN = "1234";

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

export default async (req) => {
  const store = getStore({ name: "school-bank", consistency: "strong" });
  const body = await req.json().catch(() => ({}));
  const { action } = body;

  let bank = await store.get("state", { type: "json" });
  if (!bank) {
    bank = { nextSerial: 1, students: {}, bills: {} };
  }

  if (action === "status") {
    const recentBills = Object.values(bank.bills).slice(-50).reverse();
    return Response.json({ nextSerial: bank.nextSerial, bills: recentBills });
  }

  if (action === "login") {
    const { username } = body;
    if (!username) return Response.json({ error: "Username required" });
    if (bank.students[username] === undefined) {
      bank.students[username] = 100;
      await store.setJSON("state", bank);
    }
    return Response.json({ balance: bank.students[username] });
  }

  if (action === "buy") {
    const { username, price } = body;
    const bal = bank.students[username] ?? 100;
    if (bal < price) return Response.json({ error: "Not enough funds!" });

    bank.students[username] = bal - price;
    await store.setJSON("state", bank);
    return Response.json({ balance: bank.students[username] });
  }

  if (action === "cashout") {
    const { username, amount, pref } = body;
    const bal = bank.students[username] ?? 100;
    if (amount < 1 || bal < amount) {
      return Response.json({ error: "Insufficient balance!" });
    }

    const denominations = breakIntoBills(amount, pref);
    const issuedBills = new Array();

    for (const val of denominations) {
      const serial = String(bank.nextSerial++).padStart(4, "0");
      const bill = {
        serial,
        value: val,
        owner: username,
        status: "ACTIVE"
      };
      bank.bills[serial] = bill;
      issuedBills.push(bill);
    }

    bank.students[username] = bal - amount;
    await store.setJSON("state", bank);

    return Response.json({
      balance: bank.students[username],
      issuedBills
    });
  }

  if (action === "verify") {
    const { code } = body;
    return Response.json({ bill: bank.bills[code] || null });
  }

  if (action === "redeem") {
    const { code, pin } = body;
    if (pin !== SHOPKEEPER_PIN) return Response.json({ error: "Wrong Shopkeeper PIN!" });
    if (!bank.bills[code]) return Response.json({ error: "Bill not found" });

    bank.bills[code].status = "SPENT";
    await store.setJSON("state", bank);
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown action" });
};

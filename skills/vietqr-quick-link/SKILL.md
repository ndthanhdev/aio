---
name: vietqr-quick-link
description: >
  VietQR payment QR code integration for Vietnamese bank transfers. Use this
  skill whenever generating, updating, or switching templates (`compact`,
  `compact2`, `qr_only`, `print`) on VietQR Quick Links or any Vietnamese
  bank-transfer payment QR code, or calling the VietQR bank list / tax code APIs.
---

# VietQR Quick Link

VietQR is Vietnam's national bank-transfer QR standard (NAPAS), supported by
40+ Vietnamese banking apps. **VietQR.io** provides a no-auth **Quick Link**
image URL plus public **Bank List** and **Tax Code** lookup APIs.

## Reference Documentation

| Reference                                       | When to read                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| [quick-link.md](references/quick-link.md)       | Full syntax, normalization/validation examples, TypeScript/JS helper, templates |
| [bank-list-api.md](references/bank-list-api.md) | Looking up a bank's `bin`, `code`, `shortName`, or `transferSupported` status   |
| [tax-code-api.md](references/tax-code-api.md)   | Looking up Vietnamese company details by tax code (MST) and handling errors     |

## Workflow

```
- [ ] 1. Validate inputs before emitting a URL or writing code
- [ ] 2. Normalize amounts and Vietnamese text (`addInfo`, `accountName`)
- [ ] 3. Resolve `<BANK_ID>` via the Bank List API when needed (`transferSupported === 1`)
- [ ] 4. Pick `<TEMPLATE>` and `<FORMAT>`
- [ ] 5. Emit one clean Quick Link URL (or a validated helper function in code)
```

### 1. Validate first

Check every parameter against the VietQR limits before building a URL:

- **`<ACCOUNT_NO>`:** 1–19 alphanumeric characters (`^[A-Za-z0-9]{1,19}$`).
- **`amount` (optional):** positive integer, max 13 digits (`1` to `9999999999999`). No decimals (e.g. `99.5` is invalid), no currency symbols or thousand separators.
- **`addInfo` (optional):** max 50 characters, plain unaccented ASCII letters, digits, and spaces only.

If an input violates a limit (for example a 23-digit account number or `99.5` VND) **or** the bank returns `transferSupported: 0` from `/v2/banks`, reply directly in text flagging **every** violation and asking for or suggesting corrected values (or another supported bank):

- Do **not** emit a Quick Link URL — not even as an example or with a caveat.
- Do **not** create temporary files just to count characters or test shell commands.
- Do **not** probe `img.vietqr.io` with invalid parameters.

### 2. Normalize values

- Convert natural-language Vietnamese amounts to integer VND (e.g. `"1,5 triệu đồng"` → `1500000`, `"250.000 VNĐ"` → `250000`).
- Strip all Vietnamese diacritics — **including `đ` → `d` and `Đ` → `D`** — and remove punctuation/special characters from `addInfo` (collapse repeated spaces, trim to 50 chars). Example: `"Đóng tiền điện tháng 10 - #4B"` → `Dong%20tien%20dien%20thang%2010%204B`.
- Encode query values with `encodeURIComponent` so spaces become `%20` (not `+`).

### 3. Resolve `<BANK_ID>`

Call `GET https://api.vietqr.io/v2/banks` (via `webfetch` or a single `curl`) whenever the user asks to look up a BIN/bank or you need to verify a bank:

- Check `transferSupported === 1`. If `transferSupported === 0`, warn the user that the bank does not support VietQR transfers and do **not** emit a Quick Link for it.
- Any of `bin`, `shortName`, or `code` works as `<BANK_ID>`, but **prefer the 6-digit `bin`** in production code and whenever the user asks for the BIN.

### 4. Choose `<TEMPLATE>` and `<FORMAT>`

- Templates: `compact2` (default — QR + logos + transfer details, 540×640), `compact` (QR + logos, 540×540), `qr_only` (plain QR, 480×480), `print` (print-friendly, 600×776), `loax2` (payment speaker, 583×3719), or a custom template ID from `my.vietqr.io`.
- Format: `.png` (default) or `.jpg`.

### 5. Emit output cleanly

- **Direct URL request:** return **one** clean Quick Link URL using the requested bank ID, template, and format. Do not paste extra alternative URLs with different bank IDs that conflict with what was asked.
- **Code integration:** add a small reusable helper that validates `accountNo` and `amount`, sanitizes `addInfo` at runtime, and encodes query parameters with `encodeURIComponent`. See [references/quick-link.md](references/quick-link.md) for the TypeScript/JS pattern.

## Quick Reference

```
https://img.vietqr.io/image/<BANK_ID>-<ACCOUNT_NO>-<TEMPLATE>.<FORMAT>?amount=<AMOUNT>&addInfo=<DESCRIPTION>&accountName=<ACCOUNT_NAME>
```

Example:

```
https://img.vietqr.io/image/970415-113366668888-compact2.png?amount=790000&addInfo=Thanh%20toan%20don%201234&accountName=CONG%20TY%20ACME
```

## Pitfalls

- **`đ` and `Đ` do not decompose under Unicode `NFD`:** `.normalize("NFD").replace(/[\u0300-\u036f]/g, "")` leaves `đ`/`Đ` untouched; replace `/đ/g` → `"d"` and `/Đ/g` → `"D"` explicitly.
- **`URLSearchParams` encodes spaces as `+`:** prefer `encodeURIComponent` (`%20`) when building Quick Link query strings so spaces render cleanly across all clients.
- **`accountName` is display-only:** it only prints on the generated image and is not part of the EMVCo/NAPAS QR payload; banking apps look up the real beneficiary name from NAPAS.
- **Never trust client-supplied bank details:** in web or checkout apps, read `<BANK_ID>` and `<ACCOUNT_NO>` from server/app config, not from request params or form inputs.
- **Check `transferSupported === 1`:** some banks in `/v2/banks` (such as international banks) return `transferSupported: 0` and cannot receive VietQR transfers.
- **Tax code errors return HTTP 200:** `GET /v2/business/{taxCode}` returns HTTP 200 with `code: "52"` and `data: null` when not found; always check `code === "00" && data !== null` (see [references/tax-code-api.md](references/tax-code-api.md)).
- **Production branding:** create a custom template at `my.vietqr.io` instead of relying only on the default themes.

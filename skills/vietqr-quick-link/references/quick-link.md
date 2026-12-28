# VietQR Quick Link

Quick Link is the simplest way to generate a VietQR payment QR code image — no
API key required. It returns an image (PNG/JPG) that can be embedded directly
in `<img>` tags, emails, invoices, or documents.

## Full Syntax

```
https://img.vietqr.io/image/<BANK_ID>-<ACCOUNT_NO>-<TEMPLATE>.<FORMAT>?amount=<AMOUNT>&addInfo=<DESCRIPTION>&accountName=<ACCOUNT_NAME>
```

> Use a hyphen (`-`) as the separator between `<BANK_ID>`, `<ACCOUNT_NO>`, and
> `<TEMPLATE>`.

### Example

```
https://img.vietqr.io/image/970415-113366668888-compact2.png?amount=790000&addInfo=Thanh%20toan%20don%201234&accountName=CONG%20TY%20ACME
```

---

## Parameter Reference

### 1. `<BANK_ID>` (required)

The bank identifier. Accepts any of the following formats:

| Format            | Example      | Description                                 |
| ----------------- | ------------ | ------------------------------------------- |
| BIN code          | `970415`     | 6-digit bank BIN assigned by the State Bank |
| Common short name | `vietinbank` | Popular abbreviated name                    |
| NAPAS code        | `ICB`        | Official NAPAS-assigned abbreviation        |

> Prefer the 6-digit **`bin`** in production code and whenever the user asks
> for a BIN. Look up `bin`, `shortName`, `code`, and `transferSupported` via
> the [Bank List API](bank-list-api.md).

### 2. `<ACCOUNT_NO>` (required)

The beneficiary's bank account number.

- Alphanumeric characters only (`^[A-Za-z0-9]{1,19}$`)
- Maximum **19 characters**
- Also supports **Alias Names** and **Virtual Account Numbers**

### 3. `<TEMPLATE>` (required)

Determines the visual layout of the generated QR image.

| Template   | Size (px)  | Description                                                   |
| ---------- | ---------- | ------------------------------------------------------------- |
| `compact2` | 540 × 640  | QR code + logos + transfer details (good default)             |
| `compact`  | 540 × 540  | QR code + VietQR, NAPAS, and bank logos                       |
| `qr_only`  | 480 × 480  | Plain QR code only                                            |
| `print`    | 600 × 776  | QR code + logos + full transfer details (print-friendly)      |
| `loax2`    | 583 × 3719 | QR code + logos + transfer info, for payment speaker products |

> For production use, create a **custom template** at
> [my.vietqr.io](https://my.vietqr.io) inheriting from one of the base themes
> above, then use its template ID in the Quick Link.

### 4. `<AMOUNT>` (optional, query parameter `amount`)

The transfer amount in VND.

- Must be a **positive integer** (`^[1-9]\d{0,12}$`)
- Maximum **13 digits**
- No decimals, currency symbols, or thousand separators

### 5. `<DESCRIPTION>` (optional, query parameter `addInfo`)

The transfer description / memo.

- Maximum **50 characters**
- **Plain unaccented ASCII letters, digits, and spaces only** (`^[A-Za-z0-9 ]{0,50}$`)
- Strip all Vietnamese diacritics (**including `đ` → `d` and `Đ` → `D`**) and
  remove special characters/punctuation, collapse spaces, then URL-encode with
  `encodeURIComponent` (`%20`).

### 6. `<ACCOUNT_NAME>` (optional, query parameter `accountName`)

The beneficiary name displayed on the QR image.

- Strip diacritics and URL-encode cleanly (same rules as `addInfo`).
- **Display-only:** not encoded in the EMVCo/NAPAS QR payload. Banking apps
  resolve the real beneficiary name from NAPAS using `<BANK_ID>` + `<ACCOUNT_NO>`.

---

## Normalization & Validation Examples

| Input                                   | Result                                         | Notes                                                          |
| --------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------- |
| `"1,5 triệu đồng"`                      | `amount=1500000`                               | Convert Vietnamese unit words and commas to integer VND        |
| `"250.000 VNĐ"`                         | `amount=250000`                                | Strip dots/commas and currency suffix                          |
| `"99.5"`                                | **Invalid**                                    | Reject — fractional VND is not a positive integer              |
| `"Học phí tháng 9"`                     | `addInfo=Hoc%20phi%20thang%209`                | Strip diacritics, encode spaces as `%20`                       |
| `"Đóng tiền điện tháng 10 - #4B"`       | `addInfo=Dong%20tien%20dien%20thang%2010%204B` | Replace `Đ`/`đ` explicitly, strip `-` and `#`, collapse spaces |
| `"12345678901234567890123"` (23 digits) | **Invalid**                                    | Reject — exceeds 19-character `<ACCOUNT_NO>` limit             |

### Validation Rule

Never emit a Quick Link URL built from invalid parameters (such as an
`<ACCOUNT_NO>` longer than 19 characters, a non-integer/non-positive `<AMOUNT>`
like `99.5`, or a bank with `transferSupported: 0`). Instead, explain each
violation directly in your reply and ask for or suggest corrected values.

---

## Image Format

The file extension in the URL determines the output format:

| Extension | Format |
| --------- | ------ |
| `.png`    | PNG    |
| `.jpg`    | JPEG   |

---

## TypeScript / JavaScript Implementation Pattern

Use explicit validation, handle `đ`/`Đ` alongside Unicode `NFD` decomposition,
and encode query values with `encodeURIComponent` (`%20` instead of `+`):

```ts
export type VietQrTemplate =
	| "compact2"
	| "compact"
	| "qr_only"
	| "print"
	| "loax2"
	| (string & {});

export interface VietQrOptions {
	accountName?: string;
	accountNo: string;
	addInfo?: string;
	amount?: number;
	bankId: string;
	format?: "jpg" | "png";
	template?: VietQrTemplate;
}

/** Strips Vietnamese diacritics (including đ/Đ) and special characters. */
export const sanitizeVietQrText = (value: string, maxLength = 50): string =>
	value
		.normalize("NFD")
		.replaceAll(/[\u0300-\u036f]/gu, "")
		.replaceAll("đ", "d")
		.replaceAll("Đ", "D")
		.replaceAll(/[^A-Za-z0-9 ]/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.trim()
		.slice(0, maxLength);

export const buildVietQrUrl = ({
	accountName,
	accountNo,
	addInfo,
	amount,
	bankId,
	format = "png",
	template = "compact2",
}: VietQrOptions): string => {
	if (!/^[A-Za-z0-9]+$/u.test(bankId)) {
		throw new Error(`Invalid VietQR bankId: "${bankId}"`);
	}
	if (!/^[A-Za-z0-9]{1,19}$/u.test(accountNo)) {
		throw new Error(
			`VietQR accountNo must be 1-19 alphanumeric characters, got "${accountNo}"`,
		);
	}

	const queryParts: string[] = [];
	if (amount !== undefined) {
		if (
			!Number.isInteger(amount) ||
			amount <= 0 ||
			String(amount).length > 13
		) {
			throw new Error(
				`VietQR amount must be a positive integer (max 13 digits), got ${amount}`,
			);
		}
		queryParts.push(`amount=${amount}`);
	}
	if (addInfo) {
		const clean = sanitizeVietQrText(addInfo, 50);
		if (clean) {
			queryParts.push(`addInfo=${encodeURIComponent(clean)}`);
		}
	}
	if (accountName) {
		const clean = sanitizeVietQrText(accountName, 100);
		if (clean) {
			queryParts.push(`accountName=${encodeURIComponent(clean)}`);
		}
	}

	const base = `https://img.vietqr.io/image/${bankId}-${accountNo}-${template}.${format}`;
	return queryParts.length > 0 ? `${base}?${queryParts.join("&")}` : base;
};
```

Embedding in HTML / React:

```tsx
<img
	alt="VietQR payment code"
	src={buildVietQrUrl({ accountNo, amount, addInfo, bankId })}
/>
```

---

## Custom Templates

To use Quick Link in production projects, create your own branded template:

1. Go to [my.vietqr.io](https://my.vietqr.io) and register a new account
2. Create a new template
3. Choose a base theme, update logo, and customize colors to match your brand
4. Replace `<TEMPLATE>` in the Quick Link URL with your new template's ID

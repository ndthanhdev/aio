# VietQR Tax Code Lookup API

Look up business information by Vietnamese tax code (Mã số thuế / MST). Useful
for retrieving invoice details when a customer makes a payment.

## Endpoint

```
GET https://api.vietqr.io/v2/business/{taxCode}
```

> **No authentication required.**

### Path Parameters

| Parameter | Required | Type   | Description                                                                            |
| --------- | -------- | ------ | -------------------------------------------------------------------------------------- |
| `taxCode` | Yes      | string | 10-digit enterprise MST (e.g., `0316794479`) or 13-digit branch MST (`0316794479-001`) |

## Response

### Success Response (HTTP 200)

```json
{
	"code": "00",
	"desc": "Success",
	"data": {
		"id": "0316794479",
		"name": "CÔNG TY TNHH CASSO",
		"internationalName": "CASSO COMPANY LIMITED",
		"shortName": "CASSO",
		"address": "I.102D, Nhà A, Khu Công Nghệ Phần Mềm, ..."
	}
}
```

### Not Found / Error Response (HTTP 200)

The API still responds with **HTTP 200** when a tax code is not found or
invalid, setting `code` to a non-`"00"` value and `data` to `null`:

```json
{
	"code": "52",
	"desc": "Tax code not found",
	"data": null
}
```

Always check `code === "00" && data !== null` before reading company fields.
When `code !== "00"` (e.g., `"52"`), report clearly that the tax code was not
found and do not guess or invent business details.

### Response Fields

| Field                    | Type           | Description                                         |
| ------------------------ | -------------- | --------------------------------------------------- |
| `code`                   | string         | Response code. `"00"` = success, `"52"` = not found |
| `desc`                   | string         | Human-readable result description                   |
| `data`                   | object \| null | Business object on success, `null` on error         |
| `data.id`                | string         | Tax code                                            |
| `data.name`              | string         | Official business name (Vietnamese)                 |
| `data.internationalName` | string         | International / English business name               |
| `data.shortName`         | string         | Abbreviated business name                           |
| `data.address`           | string         | Registered business address                         |

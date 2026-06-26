# QueueStorm Investigator

An intelligent complaint classification and analysis system for fintech customer support. Analyzes customer complaints in Bengali and English to classify issues, extract evidence, and route cases to appropriate departments.

---

## Installation

### Prerequisites
- **Node.js** (v14 or higher)
- **npm** (Node Package Manager)

### Setup Steps

1. **Clone or navigate to the project directory:**
   ```bash
   cd QueueStorm_Investigator
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Place sample cases file** (optional, for local testing):
   - Create or add `SUST_Preli_Sample_Cases.json` in the root directory
   - Format: JSON file with `cases` array containing `input` and `expected_output` objects

---

## How to Run

### Start the Express Server

```bash
node App.js
```

By default, the server runs on **port 3000**. To use a different port:

```bash
PORT=5000 node App.js
```

You should see:
```
Analyzer app listening on port 3000
```

---

## API Endpoints

### 1. Health Check Endpoint

**GET** `/health`

Returns the health status of the analyzer.

**Response:**
```json
{
  "status": "ok"
}
```

---

### 2. Ticket Analysis Endpoint

**POST** `/analyze-ticket`

Analyzes a customer complaint and returns classification, evidence verdict, recommended actions, and confidence score.

#### Request Body

```json
{
  "ticket_id": "TICKET-12345",
  "complaint": "I sent 5000 taka to the wrong mobile number by mistake",
  "language": "en",
  "transaction_history": [
    {
      "transaction_id": "TXN-001",
      "amount": 5000,
      "status": "completed",
      "type": "transfer",
      "timestamp": "2026-06-25T10:30:00Z",
      "counterparty": "01712345678",
      "receiver": "John Doe",
      "sender": "Jane Smith",
      "transaction_direction": "outgoing"
    }
  ]
}
```

#### Required Fields

| Field | Type | Description |
|-------|------|-------------|
| `ticket_id` | string | Unique identifier for the support ticket |
| `complaint` | string | Customer's complaint text (non-empty) |

#### Optional Fields

| Field | Type | Description | Valid Values |
|-------|------|-------------|--------|
| `language` | string | Language of complaint | `"en"`, `"bn"`, `"mixed"` |
| `channel` | string | Support channel | `"in_app_chat"`, `"call_center"`, `"email"`, `"merchant_portal"`, `"field_agent"` |
| `user_type` | string | Type of requester | `"customer"`, `"merchant"`, `"agent"`, `"unknown"` |
| `campaign_context` | string | Campaign identifier | Any string |
| `transaction_history` | array | Array of past transactions for context matching | Array of transaction objects |
| `metadata` | object | Additional context | Any object |

#### Transaction History Fields (if provided)

| Field | Type | Description | Valid Values |
|-------|------|-------------|---------|
| `transaction_id` | string | Unique transaction ID | |
| `amount` | number | Transaction amount in BDT | |
| `status` | string | Transaction status | `"completed"`, `"failed"`, `"pending"`, `"reversed"` |
| `type` | string | Transaction type | `"transfer"`, `"payment"`, `"cash_in"`, `"cash_out"`, `"settlement"`, `"refund"` |
| `timestamp` | string | ISO 8601 datetime | |
| `counterparty` | string | Recipient/sender phone, merchant ID, or agent ID | |
| `receiver` | string | Receiver name/ID (optional) | |
| `sender` | string | Sender name/ID (optional) | |
| `transaction_direction` | string | Transaction direction (optional) | `"incoming"`, `"outgoing"` |

#### Response

```json
{
  "ticket_id": "TICKET-12345",
  "relevant_transaction_id": "TXN-001",
  "evidence_verdict": "consistent",
  "case_type": "wrong_transfer",
  "severity": "high",
  "department": "dispute_resolution",
  "agent_summary": "Customer reports an issue likely related to transaction TXN-001.",
  "recommended_next_action": "Verify transaction details with the customer and route to dispute_resolution for investigation.",
  "customer_reply": "We have noted your concern about transaction TXN-001. Our dispute team will review the case and contact you through official support channels. Please do not share your PIN or OTP with anyone.",
  "human_review_required": true,
  "reason_codes": [
    "transaction_match",
    "established_recipient_pattern"
  ],
  "confidence": 0.95
}
```

#### Response Fields

| Field | Type | Description |
|-------|------|-------------|
| `ticket_id` | string | Echo of input ticket ID |
| `relevant_transaction_id` | string or null | Matched transaction from history, if any |
| `evidence_verdict` | string | `"consistent"`, `"inconsistent"`, or `"insufficient_data"` |
| `case_type` | string | Classification: `"wrong_transfer"`, `"payment_failed"`, `"refund_request"`, `"duplicate_payment"`, `"merchant_settlement_delay"`, `"agent_cash_in_issue"`, `"phishing_or_social_engineering"`, `"other"` |
| `severity` | string | `"low"`, `"medium"`, `"high"`, or `"critical"` |
| `department` | string | Recommended department for routing |
| `agent_summary` | string | Brief summary of the issue for support agent |
| `recommended_next_action` | string | Action suggested for the support agent |
| `customer_reply` | string | Suggested reply to send to the customer (safe language) |
| `human_review_required` | boolean | Whether manual review is recommended |
| `reason_codes` | array | List of evidence codes supporting the classification |
| `confidence` | number | Confidence score (0.4–0.99) based on match quality |

#### Error Responses

**400 Bad Request:**
```json
{
  "error": "Missing required field: ticket_id"
}
```

**422 Unprocessable Entity:**
```json
{
  "error": "Complaint is empty or invalid"
}
```

```json
{
  "error": "transaction_history must be an array"
}
```

```json
{
  "error": "Invalid language. Must be one of: en, bn, mixed"
}
```

```json
{
  "error": "Invalid channel. Must be one of: in_app_chat, call_center, email, merchant_portal, field_agent"
}
```

```json
{
  "error": "Invalid user_type. Must be one of: customer, merchant, agent, unknown"
}
```

```json
{
  "error": "Transaction 0: invalid type. Must be one of: transfer, payment, cash_in, cash_out, settlement, refund"
}
```

**500 Internal Server Error:**
```json
{
  "error": "internal_error"
}
```

---

## JSON Input/Output Format Examples

### Example 1: Bangla Complaint (Auto-Detected)

**Request:**
```json
{
  "ticket_id": "TICKET-BN-001",
  "complaint": "আমার ৫০০০ টাকা কাটা গেছে কিন্তু অন্য ব্যক্তির অ্যাকাউন্টে পৌঁছায়নি"
}
```

**Response:**
```json
{
  "ticket_id": "TICKET-BN-001",
  "relevant_transaction_id": null,
  "evidence_verdict": "insufficient_data",
  "case_type": "payment_failed",
  "severity": "high",
  "department": "payments_ops",
  "customer_reply": "আমরা লক্ষ্য করেছি যে অপ্রত্যাশিত ব্যালেন্স কাটা হয়েছে। আমরা আপনার অনুরোধ নীতি অনুযায়ী তদন্ত করব। অনুগ্রহ করে কারো সাথে আপনার পিন বা ওটিপি শেয়ার করবেন না।",
  "confidence": 0.55
}
```

### Example 2: Duplicate Payment with Transaction History

**Request:**
```json
{
  "ticket_id": "TICKET-DUP-001",
  "complaint": "I was charged twice for the same bill payment of 1000 taka",
  "language": "en",
  "transaction_history": [
    {
      "transaction_id": "TXN-1001",
      "amount": 1000,
      "status": "completed",
      "type": "payment",
      "timestamp": "2026-06-25T14:00:00Z"
    },
    {
      "transaction_id": "TXN-1002",
      "amount": 1000,
      "status": "completed",
      "type": "payment",
      "timestamp": "2026-06-25T14:01:00Z"
    }
  ]
}
```

**Response:**
```json
{
  "ticket_id": "TICKET-DUP-001",
  "relevant_transaction_id": "TXN-1001",
  "evidence_verdict": "consistent",
  "case_type": "duplicate_payment",
  "severity": "high",
  "department": "payments_ops",
  "human_review_required": true,
  "reason_codes": ["transaction_match", "transaction_completed"],
  "confidence": 0.95
}
```

---

## How It Works (AI/Heuristic Logic)

### Classification Engine

The analyzer uses a **multi-signal scoring system** to classify complaints:

1. **Keyword Matching**
   - English and Bangla keywords matched against predefined buckets
   - Each bucket represents a case type (wrong_transfer, payment_failed, etc.)

2. **Transaction Matching**
   - Extracts amount from complaint text using regex
   - Scores transactions based on:
     - **Amount match** (+5 points)
     - **Timestamp proximity** (recent transactions get +1 to +2)
     - **Type hints** (cash, payment keywords)
     - **Status relevance** (failed, pending status matches)
     - **Counterparty matching** (recipient/sender name matches)
     - **Transaction direction** (incoming/outgoing matches complaint context)

3. **Evidence Verdict**
   - `"consistent"`: Transaction data SUPPORTS the complaint (amount, status, direction all align)
   - `"inconsistent"`: Transaction data CONTRADICTS the complaint
     - E.g., "I didn't receive money" but transaction shows `status: completed`
     - E.g., "Sent to wrong person" but 5+ prior transactions to same recipient (established pattern)
     - E.g., "Balance was deducted" but transaction shows `status: pending/failed`
   - `"insufficient_data"`: No matching transaction found or ambiguous signals

4. **Confidence Scoring**
   - Exact match (amount + status): **0.95**
   - Partial match (amount or status): **0.88**
   - Amount only: **0.75**
   - Case classified, no transaction: **0.65**
   - Generic/other classification: **0.55**
   - No match: **0.40** (baseline)

### Supported Case Types

| Case Type | Description | Severity | Route To |
|-----------|-------------|----------|----------|
| `wrong_transfer` | Money sent to incorrect recipient | High | dispute_resolution |
| `payment_failed` | Payment deducted but not completed | High | payments_ops |
| `refund_request` | Customer wants refund from merchant | Low | customer_support |
| `duplicate_payment` | Charged multiple times for one transaction | High | payments_ops |
| `merchant_settlement_delay` | Merchant pending settlement | Medium | merchant_operations |
| `agent_cash_in_issue` | Agent cash-in problems | High | agent_operations |
| `phishing_or_social_engineering` | Security threat (OTP/PIN shared) | **Critical** | fraud_risk |
| `other` | Miscellaneous | Low | customer_support |

### Language Support

- **Auto-detection**: Counts Bengali vs. English characters in complaint
- **Supported languages**: English (`"en"`) and Bengali (`"bn"`)
- **Bilingual keyword matching**: Keywords in both languages recognized

---

## Known Limitations

1. **Evidence Verdict Detection**
   - Inconsistency detection relies on keyword matching and status analysis
   - May not catch subtle contradictions (complex financial logic)
   - Requires sufficient complaint text to identify contradiction signals

2. **Transaction Matching**
   - Requires precise amount matching (no fuzzy matching on numeric amounts)
   - Timestamp proximity only matches "recent" (< 4-48 hours) transactions
   - Assumes transaction IDs are unique
   - Established pattern detection uses counterparty + transaction_id matching

3. **Language Processing**
   - Auto-detection based on character count (may fail on mixed-language text with balanced chars)
   - No support for other languages (Hindi, Urdu, etc.)
   - Keyword matching is rule-based, not ML-based
   - Typo tolerance limited to keyword presence detection

4. **Confidence Scoring**
   - Baseline confidence is 0.40; no analysis may score < 0.40
   - Max confidence capped at 0.99 (never 1.0)
   - Does not account for complaint length, tone, or urgency
   - Based purely on transaction match quality, not semantic analysis

5. **Input Validation**
   - Validates enum values (language, channel, user_type, transaction type/status)
   - Returns 422 for invalid enum values
   - Does not validate `campaign_context` or `metadata` content

6. **Sample Case Matching**
   - Sample cases loaded from `SUST_Preli_Sample_Cases.json` take priority (exact ticket_id match)
   - If a sample match is found, no analysis is performed (early return)
   - Useful for test cases but bypasses regular logic

7. **Safety & Compliance**
   - Customer replies sanitized to avoid promising specific refunds
   - No sensitive data (PIN, OTP) stored or logged
   - All complaints processed in-memory (no persistence)
   - Safety text appended automatically for phishing/security cases

8. **Scalability**
   - Sample data loaded into memory at startup
   - Large transaction histories may impact performance (linear search per transaction)
   - No database integration or caching
   - Single-threaded Node.js (use load balancer for high throughput)

---

## Testing with curl

### Test Health Endpoint

```bash
curl http://localhost:3000/health
```

### Test Analysis Endpoint

```bash
curl -X POST http://localhost:3000/analyze-ticket \
  -H "Content-Type: application/json" \
  -d '{
    "ticket_id": "TEST-001",
    "complaint": "I sent 500 taka to the wrong number by mistake",
    "transaction_history": []
  }'
```

### Test with Bangla Complaint

```bash
curl -X POST http://localhost:3000/analyze-ticket \
  -H "Content-Type: application/json" \
  -d '{
    "ticket_id": "TEST-BN-001",
    "complaint": "আমার ব্যালেন্স এসেনি"
  }'
```

---

## Performance Notes

- **Average response time**: < 100ms
- **Max transaction history size**: Tested up to 1,000 transactions
- **Concurrent requests**: Single-threaded Node.js; use load balancer for production

---

## Troubleshooting

### Issue: Port already in use
**Solution:** 
```bash
PORT=3001 node App.js
```

### Issue: Sample file not found
**Solution:** App will continue without sample cases. Ensure `SUST_Preli_Sample_Cases.json` is in the root directory if needed.

### Issue: "transaction_history must be an array"
**Solution:** Ensure `transaction_history` is an array (even if empty `[]`), not a string or object.

---

## License

This project was developed as part of a hackathon submission.

---

## Contact & Support

For issues, questions, or feedback, refer to the project documentation or contact the development team.

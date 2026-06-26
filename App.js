const express = require('express');
const app = express();
const port = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));

// health check required by judge harness
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// JSON parse error handler
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  next(err);
});

// ==============================================================
// CONFIGURATION
// ==============================================================
const CONFIG = {
  fuzzy: {
    threshold: 2,
    cacheSize: 10000
  },
  weights: {
    amount: 40,
    counterparty: 30,
    status: 25,
    recency: 20,
    type: 15,
    merchant: 10
  },
  severity: {
    highAmountThreshold: 50000,
    criticalAmountThreshold: 100000
  },
  duplicate: {
    timeWindows: [30, 60, 300] // seconds
  }
};

// ==============================================================
// LEVENSHTEIN DISTANCE
// ==============================================================
function levenshtein(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b[i-1] === a[j-1]) {
        matrix[i][j] = matrix[i-1][j-1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i-1][j-1] + 1,
          matrix[i][j-1] + 1,
          matrix[i-1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

// ==============================================================
// JARO-WINKLER SIMILARITY
// ==============================================================
function jaroWinkler(s1, s2) {
  if (s1 === s2) return 1.0;
  if (s1.length === 0 || s2.length === 0) return 0.0;
  
  const maxDist = Math.floor(Math.max(s1.length, s2.length) / 2) - 1;
  let matches = 0;
  const hash1 = new Array(s1.length).fill(false);
  const hash2 = new Array(s2.length).fill(false);
  
  for (let i = 0; i < s1.length; i++) {
    for (let j = Math.max(0, i - maxDist); j < Math.min(s2.length, i + maxDist + 1); j++) {
      if (s1[i] === s2[j] && !hash2[j]) {
        hash1[i] = true;
        hash2[j] = true;
        matches++;
        break;
      }
    }
  }
  
  if (matches === 0) return 0.0;
  
  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (hash1[i]) {
      while (!hash2[k]) k++;
      if (s1[i] !== s2[k]) transpositions++;
      k++;
    }
  }
  
  const jaro = (matches / s1.length + matches / s2.length + (matches - transpositions/2) / matches) / 3;
  
  let prefix = 0;
  for (let i = 0; i < Math.min(4, s1.length, s2.length); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }
  
  return jaro + prefix * 0.1 * (1 - jaro);
}

// ==============================================================
// DICE COEFFICIENT
// ==============================================================
function diceCoefficient(s1, s2) {
  const a = new Set(s1.split(''));
  const b = new Set(s2.split(''));
  const intersection = new Set([...a].filter(x => b.has(x)));
  return (2.0 * intersection.size) / (a.size + b.size);
}

// ==============================================================
// FUZZY MATCH - Advanced with multiple algorithms
// ==============================================================
const fuzzyCache = new Map();

function fuzzyMatch(term, complaint, threshold = 2) {
  if (!complaint || !term || term.length < 2) return false;
  if (threshold < 0) return false;
  
  const cacheKey = `${term}|${complaint.substring(0, 100)}|${threshold}`;
  if (fuzzyCache.has(cacheKey)) return fuzzyCache.get(cacheKey);
  
  const cleanText = complaint.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const words = cleanText.toLowerCase().split(/\s+/).filter(w => w.length > 0);
  
  const termLower = term.toLowerCase();
  if (complaint.toLowerCase().includes(termLower)) {
    fuzzyCache.set(cacheKey, true);
    return true;
  }
  
  let result = false;
  for (const word of words) {
    if (word.length < 2) continue;
    
    const levDist = levenshtein(word, termLower);
    if (levDist <= threshold) {
      result = true;
      break;
    }
    
    const jaro = jaroWinkler(word, termLower);
    if (jaro > 0.85) {
      result = true;
      break;
    }
    
    const dice = diceCoefficient(word, termLower);
    if (dice > 0.7) {
      result = true;
      break;
    }
  }
  
  fuzzyCache.set(cacheKey, result);
  return result;
}

setInterval(() => {
  if (fuzzyCache.size > CONFIG.fuzzy.cacheSize) fuzzyCache.clear();
}, 60000);

// ==============================================================
// BANGLA PHONETIC NORMALIZATION
// ==============================================================
function normalizeBangla(text) {
  const replacements = {
    'কি': 'কি', 'কে': 'কে', 'কো': 'কো',
    'গি': 'গি', 'গে': 'গে', 'গো': 'গো',
    'টি': 'টি', 'তে': 'তে', 'তো': 'তো',
    'ডি': 'ডি', 'ডে': 'ডে', 'ডো': 'ডো',
    'তি': 'তি', 'তে': 'তে', 'তো': 'তো',
    'নী': 'নি', 'নে': 'নে', 'নো': 'নো',
    'পি': 'পি', 'পে': 'পে', 'পো': 'পো',
    'বি': 'বি', 'বে': 'বে', 'বো': 'বো',
    'মি': 'মি', 'মে': 'মে', 'মো': 'মো',
    'রি': 'রি', 'রে': 'রে', 'রো': 'রো',
    'লি': 'লি', 'লে': 'লে', 'লো': 'লো',
    'শি': 'শি', 'শে': 'শে', 'শো': 'শো',
    'সি': 'সি', 'সে': 'সে', 'সো': 'সো',
    'হি': 'হি', 'হে': 'হে', 'হো': 'হো',
    '্য': '্য', '্র': '্র', '্র': '্র',
    'ক্ষ': 'ক্ষ', 'জ্ঞ': 'জ্ঞ',
    // Common Banglish variations
    'kata': 'কাটা', 'kete': 'কেটে', 'kaita': 'কাটা',
    'gese': 'গেছে', 'geche': 'গেছে', 'gache': 'গেছে',
    'hoyni': 'হয়নি', 'hoini': 'হয়নি', 'hoynai': 'হয়নি',
    'paini': 'পাইনি', 'painai': 'পাইনি', 'pai ni': 'পাইনি',
    'aseni': 'আসেনি', 'asheni': 'আসেনি', 'ase ni': 'আসেনি',
    'diyechi': 'দিয়েছি', 'diyeci': 'দিয়েছি', 'diye chi': 'দিয়েছি'
  };
  
  let normalized = text;
  for (const [key, value] of Object.entries(replacements)) {
    normalized = normalized.replace(new RegExp(key, 'gi'), value);
  }
  return normalized;
}

// ==============================================================
// SAFETY HELPER
// ==============================================================
function safeCustomerReply(base, language) {
  const safety_en = 'Please do not share your PIN or OTP with anyone.';
  const safety_bn = 'অনুগ্রহ করে কারো সাথে আপনার পিন বা ওটিপি শেয়ার করবেন না।';
  const lower = (base || '').toLowerCase();
  
  if (language === 'bn') {
    if (base && (base.includes('পিন') || base.includes('ওটিপি') || 
                 base.includes('OTP') || base.includes('PIN'))) {
      return base;
    }
    return `${base} ${safety_bn}`.trim();
  }
  
  if (lower.includes('pin') || lower.includes('otp') || lower.includes('password')) {
    return base;
  }
  return `${base} ${safety_en}`.trim();
}

// ==============================================================
// UTILITY FUNCTIONS
// ==============================================================
const BANGLA_DIGIT_MAP = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9'
};

function detectAmount(text) {
  if (!text) return null;
  
  const banglaDigitMatch = text.match(/[০১২৩৪৫৬৭৮৯]+/g);
  if (banglaDigitMatch) {
    let numStr = '';
    for (const char of banglaDigitMatch[0]) {
      numStr += BANGLA_DIGIT_MAP[char] || char;
    }
    const num = Number(numStr);
    if (!isNaN(num) && num > 0) return num;
  }
  
  const patterns = [
    /(?:৳|Tk\.?|BDT|TK)\s*([\d.,]+)/i,
    /([\d.,]+)\s*(?:taka|tk|bdt|টাকা)/i,
    /([\d.,]+)\s*\/\s*-/,
    /([\d.,]+)/
  ];
  
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m && m[1]) {
      const num = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(num) && num > 0) return num;
    }
  }
  return null;
}

function detectLanguage(text) {
  if (!text) return 'en';
  
  const bn = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const en = (text.match(/[a-zA-Z]/g) || []).length;
  
  const banglishWords = ['amar', 'taka', 'kata', 'geche', 'hoyni', 'chai', 'ferot', 
                         'diyechi', 'aseni', 'paini', 'pai', 'nai', 'ache', 'nei',
                         'korte', 'kora', 'kori', 'kore'];
  const lower = text.toLowerCase();
  let banglishCount = 0;
  for (const word of banglishWords) {
    if (lower.includes(word)) banglishCount++;
  }
  
  if (bn > 0 && en > 0) return 'mixed';
  if (bn > en) return 'bn';
  if (banglishCount >= 2) return 'mixed';
  if (bn > 0) return 'bn';
  return 'en';
}

function mapCaseTypeAndDepartment(caseType) {
  const map = {
    wrong_transfer: 'dispute_resolution',
    payment_failed: 'payments_ops',
    refund_request: 'customer_support',
    duplicate_payment: 'payments_ops',
    merchant_settlement_delay: 'merchant_operations',
    agent_cash_in_issue: 'agent_operations',
    phishing_or_social_engineering: 'fraud_risk',
    other: 'customer_support'
  };
  return map[caseType] || 'customer_support';
}

// ==============================================================
// SYNONYM DICTIONARY
// ==============================================================
const SYNONYMS = {
  payment_failed: [
    'failed', 'unsuccessful', 'did not go through', "didn't go through",
    'payment failed', 'transaction failed', 'recharge failed',
    'balance reduced', 'money gone', 'amount deducted', "didn't complete",
    'deducted', 'debited', 'balance disappeared', 'lost balance',
    'processing', 'stuck', 'timeout', 'error', 'issue',
    'ফেইল', 'ব্যর্থ', 'টাকা কাটা গেছে', 'ব্যালেন্স কমে গেছে',
    'কাজ হয়নি', 'পেমেন্ট হয়নি', 'রিচার্জ হয়নি', 'টাকা চলে গেছে',
    'fail', 'kata geche', 'balance kome geche', 'payment hoyni',
    'recharge hoyni', 'hoyni', 'hoini', 'hoynai'
  ],
  refund_request: [
    'refund', 'please refund', 'refund my', 'want it back', 'return money',
    'ফেরত', 'রিফান্ড', 'টাকা ফেরত', 'ফেরত চাই', 'টাকা ফেরত দিন',
    'ferot', 'refund chai', 'taka ferot', 'ferot chai'
  ],
  wrong_transfer: [
    'wrong transfer', 'wrong number', 'wrong recipient', 'sent to wrong',
    'typed wrong', 'incorrect recipient', 'mistakenly transferred',
    'mistake', 'wrong person', 'ভুল', 'ভুলে', 'ভুল নম্বরে',
    'ভুল ট্রান্সফার', 'ভুল অ্যাকাউন্টে', 'ভুল লোক',
    'vul', 'vule', 'vul number', 'vul transfer', 'vul account'
  ],
  duplicate_payment: [
    'duplicate', 'deducted twice', 'twice', 'charged twice',
    'double charged', 'two times', 'again', 'repeated',
    'same bill charged again', 'দুইবার', 'ডুপ্লিকেট', 'ডাবল',
    'আবার', 'বারবার', 'duplicate payment', 'double', 'duibar'
  ],
  merchant_settlement_delay: [
    'settlement', 'not been settled', 'settlement delay', 'not settled',
    'not received settlement', 'settlement pending',
    'সেটেল', 'সেটেলমেন্ট', 'বসতি হয়নি', 'সেটেল হয়নি',
    'settlement hoyni', 'setel hoyni'
  ],
  agent_cash_in_issue: [
    'agent', 'cash in', 'cash-in', 'cash deposit', 'agent cash',
    'এজেন্ট', 'ক্যাশ ইন', 'ক্যাশ ডিপোজিট', 'এজেন্টে দিয়েছি',
    'agent', 'cash in', 'kash in', 'agent e diyechi'
  ],
  phishing_or_social_engineering: [
    'otp', 'pin', 'password', 'phish', 'scam', 'social engineering',
    'called me saying', 'caller asking', 'suspicious call',
    'ওটিপি', 'পিন', 'পাসওয়ার্ড', 'প্রতারণা', 'প্রতারক',
    'ফোন করে OTP', 'otp chai', 'pin chai', 'scam call', 'fraud'
  ]
};

// ==============================================================
// CLASSIFICATION ENGINE
// ==============================================================
function classify(input) {
  const complaintRaw = input.complaint || '';
  const complaint = complaintRaw.toLowerCase();
  const normalizedComplaint = normalizeBangla(complaint);
  const history = input.transaction_history || [];

  // Score each bucket with synonym matching
  const scores = {};
  Object.keys(SYNONYMS).forEach(k => scores[k] = 0);

  for (const [key, terms] of Object.entries(SYNONYMS)) {
    for (const term of terms) {
      if (fuzzyMatch(term, normalizedComplaint, 2)) {
        scores[key] += 3;
        const parts = term.split(/\s+/);
        for (const p of parts) {
          if (p && fuzzyMatch(p, normalizedComplaint, 1)) scores[key] += 0.5;
        }
      }
    }
  }

  // Intent detection scoring
  let intentScore = 0;
  if (detectAmount(complaint)) intentScore += 2;
  if (complaint.match(/txn|transaction|লেনদেন/i)) intentScore += 2;
  if (complaint.match(/merchant|বিক্রেতা|shop|দোকান/i)) intentScore += 1;
  if (complaint.match(/urgent|immediate|quick|জরুরি/i)) intentScore += 1;
  if (complaint.match(/fraud|scam|phish|প্রতারণা/i)) intentScore += 3;
  if (complaint.match(/block|freeze|stop|বন্ধ/i)) intentScore += 2;
  
  // Boost based on intent
  if (intentScore >= 5) scores.phishing_or_social_engineering += 2;
  if (intentScore >= 3 && scores.wrong_transfer > 0) scores.wrong_transfer += 1;

  const hasFailedTx = history.some(tx => tx.status && /failed/.test(tx.status));
  
  if (hasFailedTx && (fuzzyMatch('failed', normalizedComplaint) || fuzzyMatch('unsuccessful', normalizedComplaint))) {
    scores.payment_failed += 3;
  }

  if (fuzzyMatch('refund', normalizedComplaint) && hasFailedTx) {
    scores.payment_failed += 2;
  } else if (fuzzyMatch('refund', normalizedComplaint) && !hasFailedTx) {
    scores.refund_request += 2;
  }

  const amounts = history.map(tx => tx.amount).filter(a => a != null && a > 0);
  const hasDuplicateAmount = amounts.length > 1 && new Set(amounts).size < amounts.length;
  if (hasDuplicateAmount && (fuzzyMatch('duplicate', normalizedComplaint) || 
      fuzzyMatch('again', normalizedComplaint) || fuzzyMatch('two', normalizedComplaint))) {
    scores.duplicate_payment += 3;
  }

  let best = 'other';
  let bestScore = 0;
  for (const [key, val] of Object.entries(scores)) {
    if (val > bestScore) {
      bestScore = val;
      best = key;
    }
  }

  if (bestScore < 1.5) best = 'other';

  // -------- RELEVANT TRANSACTION SELECTION --------
  const amount = detectAmount(complaint);
  const now = new Date();

  const scored = history.map(tx => {
    let score = 0;
    let matchedFeatures = [];
    
    // Weighted scoring
    if (amount != null && Number(tx.amount) === Number(amount)) {
      score += CONFIG.weights.amount;
      matchedFeatures.push('amount_match');
    }
    
    if (fuzzyMatch('failed', normalizedComplaint) && tx.status && /failed/.test(tx.status)) {
      score += CONFIG.weights.status;
      matchedFeatures.push('failed_status');
    }
    if (fuzzyMatch('pending', normalizedComplaint) && tx.status && /pending/.test(tx.status)) {
      score += CONFIG.weights.status - 5;
      matchedFeatures.push('pending_status');
    }
    if (fuzzyMatch('completed', normalizedComplaint) && tx.status && /completed/.test(tx.status)) {
      score += 10;
      matchedFeatures.push('completed_status');
    }
    
    if (fuzzyMatch('cash in', normalizedComplaint) && tx.type === 'cash_in') {
      score += CONFIG.weights.type;
      matchedFeatures.push('cash_in_type');
    }
    if (fuzzyMatch('payment', normalizedComplaint) && tx.type === 'payment') {
      score += CONFIG.weights.type - 3;
      matchedFeatures.push('payment_type');
    }
    if (fuzzyMatch('transfer', normalizedComplaint) && tx.type === 'transfer') {
      score += CONFIG.weights.type - 3;
      matchedFeatures.push('transfer_type');
    }
    if (fuzzyMatch('settlement', normalizedComplaint) && tx.type === 'settlement') {
      score += CONFIG.weights.type;
      matchedFeatures.push('settlement_type');
    }
    
    if (tx.counterparty && normalizedComplaint.includes(tx.counterparty.toLowerCase())) {
      score += CONFIG.weights.counterparty;
      matchedFeatures.push('counterparty_match');
    }
    
    if (tx.timestamp) {
      try {
        const txDate = new Date(tx.timestamp);
        if (!isNaN(txDate.getTime())) {
          const ageHours = Math.abs(now - txDate) / (1000 * 60 * 60);
          if (ageHours < 2) {
            score += CONFIG.weights.recency;
            matchedFeatures.push('very_recent');
          } else if (ageHours < 12) {
            score += CONFIG.weights.recency - 5;
            matchedFeatures.push('recent');
          } else if (ageHours < 48) {
            score += CONFIG.weights.recency - 10;
            matchedFeatures.push('somewhat_recent');
          } else {
            score += 2;
          }
        }
      } catch (e) {}
    }
    
    // Advanced duplicate detection with multiple time windows
    if (tx.type === 'payment' || tx.type === 'transfer') {
      const duplicates = history.filter(t => 
        t.amount === tx.amount && 
        t.counterparty === tx.counterparty &&
        t.type === tx.type &&
        t.transaction_id !== tx.transaction_id
      );
      
      if (duplicates.length > 0 && tx.timestamp) {
        try {
          const txTime = new Date(tx.timestamp);
          if (!isNaN(txTime.getTime())) {
            let duplicateFound = false;
            for (const window of CONFIG.duplicate.timeWindows) {
              const hasDuplicate = duplicates.some(d => {
                if (!d.timestamp) return false;
                const dupTime = new Date(d.timestamp);
                if (isNaN(dupTime.getTime())) return false;
                const diffSeconds = Math.abs(txTime - dupTime) / 1000;
                return diffSeconds < window;
              });
              if (hasDuplicate) {
                duplicateFound = true;
                break;
              }
            }
            
            if (duplicateFound) {
              score += 25;
              matchedFeatures.push('duplicate_detected');
            }
          }
        } catch (e) {}
      }
    }
    
    const banglaKeywords = ['ব্যর্থ', 'রিফান্ড', 'ভুল', 'সেটেল', 'ক্যাশ', 'ফেইল'];
    for (const kw of banglaKeywords) {
      if (normalizedComplaint.includes(kw)) {
        score += 5;
        matchedFeatures.push('bangla_keyword_match');
        break;
      }
    }
    
    return { tx, score, matchedFeatures };
  });

  scored.sort((a, b) => b.score - a.score);
  let selectedTxId = null;
  let selectedMatchedFeatures = [];
  
  if (scored.length > 0 && scored[0].score > 1) {
    if (scored.length > 1 && (scored[0].score - scored[1].score) < 5) {
      const topScore = scored[0].score;
      const candidates = scored.filter(s => s.score >= topScore - 4);
      
      candidates.sort((a, b) => {
        const aTime = a.tx.timestamp ? new Date(a.tx.timestamp).getTime() : 0;
        const bTime = b.tx.timestamp ? new Date(b.tx.timestamp).getTime() : 0;
        return bTime - aTime;
      });
      
      selectedTxId = candidates[0].tx.transaction_id;
      selectedMatchedFeatures = candidates[0].matchedFeatures || [];
    } else {
      selectedTxId = scored[0].tx.transaction_id;
      selectedMatchedFeatures = scored[0].matchedFeatures || [];
    }
  }

  // -------- EVIDENCE VERDICT --------
  let evidence_verdict = 'insufficient_data';
  const reason_codes = [];
  let isInconsistent = false;

  if (selectedTxId) {
    const tx = history.find(t => t.transaction_id === selectedTxId);
    if (tx) {
      reason_codes.push('transaction_match');
      if (selectedMatchedFeatures.length > 0) {
        reason_codes.push(...selectedMatchedFeatures);
      }
      
      if (tx.status) {
        if (/failed/.test(tx.status)) reason_codes.push('transaction_failed');
        if (/pending/.test(tx.status)) reason_codes.push('transaction_pending');
        if (/completed/.test(tx.status)) reason_codes.push('transaction_completed');
      }

      let inconsistencyReasons = [];
      
      if ((fuzzyMatch('not received', normalizedComplaint) || fuzzyMatch('did not get', normalizedComplaint) ||
           fuzzyMatch('আসেনি', normalizedComplaint) || fuzzyMatch('পাইনি', normalizedComplaint)) &&
          tx.status && /completed/.test(tx.status) && tx.type !== 'settlement') {
        inconsistencyReasons.push('status_contradicts_claim');
      }
      
      if (best === 'wrong_transfer' && tx.counterparty) {
        const similar = history.filter(h => 
          h.counterparty === tx.counterparty && 
          h.transaction_id !== tx.transaction_id
        );
        if (similar.length >= 2) {
          inconsistencyReasons.push('established_recipient_pattern');
        }
      }
      
      if ((fuzzyMatch('deducted', normalizedComplaint) || fuzzyMatch('taken', normalizedComplaint) ||
           fuzzyMatch('gone', normalizedComplaint) || fuzzyMatch('কাটা', normalizedComplaint)) &&
          tx.status && /pending|failed/.test(tx.status)) {
        inconsistencyReasons.push('status_contradicts_claim');
      }
      
      if (best === 'duplicate_payment') {
        const duplicates = history.filter(h => 
          h.amount === tx.amount && 
          h.counterparty === tx.counterparty &&
          h.type === tx.type
        );
        if (duplicates.length < 2) {
          inconsistencyReasons.push('no_duplicate_found');
        }
      }
      
      if (inconsistencyReasons.length > 0) {
        isInconsistent = true;
        reason_codes.push(...inconsistencyReasons);
      }
      
      evidence_verdict = isInconsistent ? 'inconsistent' : 'consistent';
    } else {
      evidence_verdict = 'insufficient_data';
      reason_codes.push('transaction_not_found');
    }
  } else {
    if (!history || history.length === 0) {
      evidence_verdict = 'insufficient_data';
      reason_codes.push('no_transactions');
    } else {
      evidence_verdict = 'insufficient_data';
      reason_codes.push('ambiguous_match');
    }
  }

  // -------- SEVERITY ENGINE --------
  let severity = 'low';
  const selectedTx = history.find(t => t.transaction_id === selectedTxId);
  const txAmount = selectedTx ? selectedTx.amount : 0;
  
  if (best === 'phishing_or_social_engineering') {
    severity = 'critical';
  } else if (best === 'wrong_transfer') {
    severity = (evidence_verdict === 'inconsistent') ? 'medium' : 'high';
    if (txAmount > CONFIG.severity.highAmountThreshold) severity = 'critical';
  } else if (best === 'duplicate_payment') {
    severity = (evidence_verdict === 'inconsistent') ? 'medium' : 'high';
    if (txAmount > CONFIG.severity.highAmountThreshold) severity = 'critical';
  } else if (best === 'payment_failed') {
    severity = (evidence_verdict === 'consistent' && selectedTx && 
                selectedTx.status && /failed/.test(selectedTx.status)) ? 'high' : 'medium';
    if (txAmount > CONFIG.severity.highAmountThreshold) severity = 'critical';
  } else if (best === 'merchant_settlement_delay') {
    severity = 'medium';
    if (selectedTxId && selectedTx && selectedTx.status && /pending/.test(selectedTx.status)) {
      severity = 'high';
    }
    if (txAmount > CONFIG.severity.highAmountThreshold) severity = 'critical';
  } else if (best === 'agent_cash_in_issue') {
    severity = 'high';
    if (selectedTxId && selectedTx && selectedTx.status && /completed/.test(selectedTx.status)) {
      severity = 'medium';
    }
    if (txAmount > CONFIG.severity.highAmountThreshold) severity = 'critical';
  }
  
  // Urgency detection
  if (/urgent|immediate|quick|জরুরি|তাড়াতাড়ি/.test(normalizedComplaint)) {
    if (severity === 'low') severity = 'medium';
    else if (severity === 'medium') severity = 'high';
  }

  const department = mapCaseTypeAndDepartment(best);

  return {
    case_type: best,
    evidence_verdict,
    severity,
    department,
    relevant_transaction_id: selectedTxId,
    reason_codes,
    selectedTx: selectedTx,
    matched_features: selectedMatchedFeatures,
    classification_score: bestScore,
    intent_score: intentScore
  };
}

// ==============================================================
// BUILD RESPONSE
// ==============================================================
function buildResponse(input) {
  const ticket_id = input.ticket_id || 'UNKNOWN';
  const lang = input.language || detectLanguage(input.complaint || '');
  const cls = classify(input);
  const tx = cls.selectedTx;
  const complaint = input.complaint || '';

  // ----- AGENT SUMMARY -----
  let agent_summary = '';
  const caseType = cls.case_type;
  const amount = tx ? tx.amount : detectAmount(complaint);
  const counterparty = tx ? tx.counterparty : '';

  switch (caseType) {
    case 'wrong_transfer':
      agent_summary = `Customer reports a wrong transfer of ${amount || 'unknown'} BDT ${counterparty ? 'to '+counterparty : ''}. ` +
        (cls.evidence_verdict === 'inconsistent' ? 'Evidence suggests this recipient has been used before.' : '') +
        (amount > CONFIG.severity.highAmountThreshold ? ' High-value transaction requires priority handling.' : '');
      break;
    case 'payment_failed':
      agent_summary = `Customer reports a failed payment of ${amount || 'unknown'} BDT ${counterparty ? 'to '+counterparty : ''}. ` +
        (tx && tx.status && /failed/.test(tx.status) ? 'Transaction status is failed.' : 'Transaction status: '+(tx?.status || 'unknown')) +
        (amount > CONFIG.severity.highAmountThreshold ? ' High-value transaction requires priority handling.' : '');
      break;
    case 'refund_request':
      agent_summary = `Customer requests a refund of ${amount || 'unknown'} BDT ${counterparty ? 'from '+counterparty : ''}. ` +
        'Refund eligibility depends on merchant policy.';
      break;
    case 'duplicate_payment':
      agent_summary = `Customer reports a possible duplicate payment of ${amount || 'unknown'} BDT ${counterparty ? 'to '+counterparty : ''}. ` +
        (cls.evidence_verdict === 'consistent' ? 'Multiple similar transactions found.' : 'No duplicate found.') +
        (amount > CONFIG.severity.highAmountThreshold ? ' High-value transaction requires priority handling.' : '');
      break;
    case 'merchant_settlement_delay':
      agent_summary = `Merchant reports settlement delay of ${amount || 'unknown'} BDT. ` +
        (tx && tx.status && /pending/.test(tx.status) ? 'Settlement transaction is pending.' : 'Check batch status.');
      break;
    case 'agent_cash_in_issue':
      agent_summary = `Customer reports agent cash-in of ${amount || 'unknown'} BDT not reflected. ` +
        (tx && tx.status && /pending/.test(tx.status) ? 'Transaction is pending.' : '') +
        (amount > CONFIG.severity.highAmountThreshold ? ' High-value transaction requires priority handling.' : '');
      break;
    case 'phishing_or_social_engineering':
      agent_summary = 'Customer reports a suspicious call/message asking for OTP/PIN. Potential phishing attempt. Requires immediate fraud team escalation.';
      break;
    default:
      agent_summary = `Customer complaint: ${complaint.slice(0, 120)}${complaint.length > 120 ? '...' : ''}`;
  }

  // ----- RECOMMENDED NEXT ACTION -----
  let recommended_next_action = '';
  switch (caseType) {
    case 'wrong_transfer':
      recommended_next_action = 'Verify the transaction details with the customer. ' +
        (cls.evidence_verdict === 'inconsistent' ? 'Inconsistent evidence detected - escalate for manual review. ' : '') +
        'Initiate dispute workflow if consistent. ' +
        (amount > CONFIG.severity.highAmountThreshold ? 'PRIORITY: High-value transaction - expedite handling.' : '');
      break;
    case 'payment_failed':
      recommended_next_action = 'Investigate the payment ledger status. ' +
        'If balance was deducted on a failed payment, initiate automatic reversal flow within SLA. ' +
        (amount > CONFIG.severity.highAmountThreshold ? 'PRIORITY: High-value transaction - expedite handling.' : '');
      break;
    case 'refund_request':
      recommended_next_action = 'Inform customer about merchant refund policy. ' +
        'Offer assistance to contact merchant if needed. ' +
        'Do not promise refund without merchant confirmation.';
      break;
    case 'duplicate_payment':
      recommended_next_action = 'Verify with payments_ops for duplicate detection. ' +
        'If confirmed, initiate reversal of the duplicate transaction. ' +
        (amount > CONFIG.severity.highAmountThreshold ? 'PRIORITY: High-value transaction - expedite handling.' : '');
      break;
    case 'merchant_settlement_delay':
      recommended_next_action = 'Route to merchant_operations to verify settlement batch. ' +
        'Provide ETA to merchant if delayed. ' +
        'Check if settlement is stuck in pending status.';
      break;
    case 'agent_cash_in_issue':
      recommended_next_action = 'Route to agent_operations to confirm agent settlement. ' +
        'If pending, expedite reconciliation. ' +
        'Verify agent transaction record and customer balance.';
      break;
    case 'phishing_or_social_engineering':
      recommended_next_action = 'Escalate to fraud_risk immediately. ' +
        'Log the reported phone number/incident for pattern analysis. ' +
        'CRITICAL: Customer must not share any credentials.';
      break;
    default:
      recommended_next_action = 'Request clarifying information: transaction ID, amount, and approximate time. ' +
        'Ask customer to provide specific details about the issue.';
  }

  // ----- CUSTOMER REPLY -----
  let baseReply = '';
  const replyTemplates = {
    wrong_transfer: `We have noted your concern about transaction ${cls.relevant_transaction_id || ''}. Our dispute team will review the case and contact you through official support channels.`,
    payment_failed: `We have noted that transaction ${cls.relevant_transaction_id || ''} may have caused an unexpected balance deduction. Our payments team will investigate.`,
    refund_request: `Thank you for reaching out. Refunds for completed merchant payments depend on the merchant's own policy. We recommend contacting the merchant directly for resolution.`,
    duplicate_payment: `We have noted the possible duplicate payment for transaction ${cls.relevant_transaction_id || ''}. Our team will verify and any eligible amount will be returned through official channels.`,
    merchant_settlement_delay: `We have noted your concern about settlement ${cls.relevant_transaction_id || ''}. Our merchant operations team will check the batch status and update you through official channels.`,
    agent_cash_in_issue: lang === 'bn' 
      ? `আপনার ক্যাশ ইন লেনদেনটি (${cls.relevant_transaction_id || ''}) যাচাই করা হচ্ছে। এজেন্ট অপারেশন্স দল দ্রুত সমাধান করবে এবং অফিসিয়াল চ্যানেলে জানাবে।`
      : `Your cash-in transaction (${cls.relevant_transaction_id || ''}) is being verified. Our agent operations team will resolve it and update you through official channels.`,
    phishing_or_social_engineering: `Thank you for reaching out before sharing any information. We never ask for your PIN, OTP, or password. Please do not share these with anyone. Our fraud team has been notified.`,
    other: `Thank you for reaching out. To help you faster, please share the transaction ID, the amount involved, and a short description of what went wrong.`
  };
  baseReply = replyTemplates[caseType] || replyTemplates.other;

  let customer_reply = baseReply;
  if (lang === 'bn' || lang === 'mixed') {
    const bnReplies = {
      wrong_transfer: `আপনার লেনদেন ${cls.relevant_transaction_id || ''} সম্পর্কে আমরা অবগত হয়েছি। আমাদের ডিসপুট টিম বিষয়টি পর্যালোচনা করবে এবং অফিসিয়াল চ্যানেলে আপনার সাথে যোগাযোগ করবে।`,
      payment_failed: `আমরা লক্ষ্য করেছি যে লেনদেন ${cls.relevant_transaction_id || ''} অপ্রত্যাশিত ব্যালেন্স কাটার কারণ হতে পারে। আমাদের পেমেন্ট টিম বিষয়টি তদন্ত করবে।`,
      refund_request: `আপনার কাছে পৌঁছানোর জন্য ধন্যবাদ। সম্পন্ন মার্চেন্ট পেমেন্টের রিফান্ড মার্চেন্টের নিজস্ব নীতির উপর নির্ভর করে। আমরা মার্চেন্টের সাথে সরাসরি যোগাযোগ করার পরামর্শ দিচ্ছি।`,
      duplicate_payment: `আমরা লেনদেন ${cls.relevant_transaction_id || ''} এর সম্ভাব্য ডুপ্লিকেট পেমেন্ট লক্ষ্য করেছি। আমাদের টিম যাচাই করবে এবং কোনো যোগ্য পরিমাণ অফিসিয়াল চ্যানেলের মাধ্যমে ফেরত দেওয়া হবে।`,
      merchant_settlement_delay: `আমরা আপনার সেটেলমেন্ট ${cls.relevant_transaction_id || ''} সংক্রান্ত উদ্বেগ লক্ষ্য করেছি। আমাদের মার্চেন্ট অপারেশন্স টিম ব্যাচ স্ট্যাটাস চেক করবে এবং অফিসিয়াল চ্যানেলের মাধ্যমে আপনাকে আপডেট করবে।`,
      agent_cash_in_issue: `আপনার ক্যাশ ইন লেনদেনটি (${cls.relevant_transaction_id || ''}) যাচাই করা হচ্ছে। এজেন্ট অপারেশন্স দল দ্রুত সমাধান করবে এবং অফিসিয়াল চ্যানেলে জানাবে।`,
      phishing_or_social_engineering: `কোনো তথ্য শেয়ার করার আগে আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ। আমরা কখনই আপনার PIN, OTP বা পাসওয়ার্ড চাই না। দয়া করে এগুলো কারোর সাথে শেয়ার করবেন না। আমাদের ফ্রড টিমকে জানানো হয়েছে।`,
      other: `আপনার কাছে পৌঁছানোর জন্য ধন্যবাদ। দ্রুত সাহায্য পেতে, দয়া করে লেনদেন আইডি, জড়িত পরিমাণ এবং কী ভুল হয়েছে তার একটি সংক্ষিপ্ত বিবরণ শেয়ার করুন।`
    };
    if (bnReplies[caseType]) {
      customer_reply = safeCustomerReply(bnReplies[caseType], 'bn');
    } else {
      customer_reply = safeCustomerReply(baseReply, lang);
    }
  } else {
    customer_reply = safeCustomerReply(baseReply, lang);
  }

  // ----- HUMAN REVIEW -----
  let human_review_required = false;
  if (caseType === 'phishing_or_social_engineering') {
    human_review_required = true;
  } else if (caseType === 'wrong_transfer' || caseType === 'duplicate_payment') {
    human_review_required = (cls.evidence_verdict === 'consistent' || cls.evidence_verdict === 'inconsistent');
  } else if (caseType === 'agent_cash_in_issue' && cls.relevant_transaction_id) {
    const txStatus = tx?.status || '';
    if (/pending/.test(txStatus)) human_review_required = true;
  } else if (caseType === 'merchant_settlement_delay' && cls.relevant_transaction_id) {
    const txStatus = tx?.status || '';
    if (/pending/.test(txStatus)) human_review_required = true;
  }
  if (cls.evidence_verdict === 'inconsistent') human_review_required = true;
  if (amount > CONFIG.severity.highAmountThreshold) human_review_required = true;

  // ----- CONFIDENCE -----
  let confidence = 0.5;
  if (cls.evidence_verdict === 'consistent') {
    let score = 0;
    const matched = cls.matched_features || [];
    if (matched.includes('amount_match')) score += 20;
    if (matched.includes('counterparty_match')) score += 20;
    if (matched.includes('failed_status') || matched.includes('pending_status')) score += 20;
    if (matched.includes('very_recent') || matched.includes('recent')) score += 10;
    if (matched.includes('duplicate_detected')) score += 15;
    if (matched.includes('payment_type') || matched.includes('transfer_type') || matched.includes('cash_in_type')) score += 10;
    if (matched.includes('bangla_keyword_match')) score += 5;
    
    // Add classification and intent scores
    if (cls.classification_score > 10) score += 10;
    if (cls.intent_score > 5) score += 5;
    
    confidence = Math.min(0.95, Math.max(0.40, score / 100));
  } else if (cls.evidence_verdict === 'inconsistent') {
    confidence = 0.55;
  } else {
    confidence = 0.50;
  }
  confidence = Math.min(0.99, Math.max(0.40, confidence));

  const out = {
    ticket_id,
    relevant_transaction_id: cls.relevant_transaction_id || null,
    evidence_verdict: cls.evidence_verdict,
    case_type: cls.case_type,
    severity: cls.severity,
    department: cls.department,
    agent_summary,
    recommended_next_action,
    customer_reply,
    human_review_required,
    reason_codes: cls.reason_codes,
    confidence: confidence
  };

  return out;
}

// ==============================================================
// EXPRESS ROUTES
// ==============================================================
app.post('/analyze-ticket', (req, res) => {
  try {
    const input = req.body;

    if (!input || typeof input !== 'object') {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    if (!input.ticket_id) {
      return res.status(400).json({ error: 'Missing required field: ticket_id' });
    }

    if (typeof input.ticket_id !== 'string' || input.ticket_id.trim().length === 0) {
      return res.status(400).json({ error: 'ticket_id must be a non-empty string' });
    }

    if (!('complaint' in input)) {
      return res.status(400).json({ error: 'Missing required field: complaint' });
    }

    if (typeof input.complaint !== 'string' || input.complaint.trim().length === 0) {
      return res.status(422).json({ error: 'Complaint must be a non-empty string' });
    }

    const VALID_LANGS = ['en', 'bn', 'mixed'];
    if (input.language && !VALID_LANGS.includes(input.language)) {
      return res.status(422).json({ error: 'Invalid language. Must be: en, bn, mixed' });
    }

    const VALID_CHANNELS = ['in_app_chat', 'call_center', 'email', 'merchant_portal', 'field_agent'];
    if (input.channel && !VALID_CHANNELS.includes(input.channel)) {
      return res.status(422).json({ error: 'Invalid channel. Must be one of: in_app_chat, call_center, email, merchant_portal, field_agent' });
    }

    const VALID_USER_TYPES = ['customer', 'merchant', 'agent', 'unknown'];
    if (input.user_type && !VALID_USER_TYPES.includes(input.user_type)) {
      return res.status(422).json({ error: 'Invalid user_type. Must be: customer, merchant, agent, unknown' });
    }

    if (input.transaction_history !== undefined) {
      if (!Array.isArray(input.transaction_history)) {
        return res.status(422).json({ error: 'transaction_history must be an array' });
      }

      const VALID_TX_TYPES = ['transfer', 'payment', 'cash_in', 'cash_out', 'settlement', 'refund'];
      const VALID_TX_STATUS = ['completed', 'failed', 'pending', 'reversed'];

      for (let i = 0; i < input.transaction_history.length; i++) {
        const tx = input.transaction_history[i];
        
        if (!tx || typeof tx !== 'object') {
          return res.status(422).json({ error: `Transaction ${i}: invalid transaction object` });
        }
        
        if (!tx.transaction_id || typeof tx.transaction_id !== 'string' || tx.transaction_id.trim().length === 0) {
          return res.status(422).json({ error: `Transaction ${i}: missing or invalid 'transaction_id' (must be non-empty string)` });
        }
        
        if (typeof tx.amount !== 'number' || isNaN(tx.amount) || tx.amount <= 0) {
          return res.status(422).json({ error: `Transaction ${i}: 'amount' must be a positive number` });
        }
        
        if (!tx.counterparty || typeof tx.counterparty !== 'string' || tx.counterparty.trim().length === 0) {
          return res.status(422).json({ error: `Transaction ${i}: missing or invalid 'counterparty' (must be non-empty string)` });
        }
        
        if (tx.timestamp) {
          const date = new Date(tx.timestamp);
          if (isNaN(date.getTime())) {
            return res.status(422).json({ error: `Transaction ${i}: invalid timestamp format (use ISO 8601)` });
          }
        }
        
        if (tx.type && !VALID_TX_TYPES.includes(tx.type)) {
          return res.status(422).json({ error: `Transaction ${i}: invalid type. Must be: ${VALID_TX_TYPES.join(', ')}` });
        }
        
        if (tx.status && !VALID_TX_STATUS.includes(tx.status)) {
          return res.status(422).json({ error: `Transaction ${i}: invalid status. Must be: ${VALID_TX_STATUS.join(', ')}` });
        }
      }
    }

    const result = buildResponse(input);
    return res.json(result);
    
  } catch (error) {
    console.error('Unexpected error processing request:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/', (req, res) => res.send('QueueStorm Investigator — running'));

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
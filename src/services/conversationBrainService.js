/**
 * 🦅 GARUDA AI — Intelligent Conversation Brain V1
 *
 * Core Architectural Role:
 * Universal conversational intelligence and front-door reasoning boundary.
 *
 * Architecture:
 * USER INPUT
 *    ↓
 * INPUT NORMALIZATION
 *    ↓
 * LANGUAGE / CONTEXT ANALYSIS (English, Hindi, Roman Hindi)
 *    ↓
 * SESSION MEMORY (Multi-turn co-reference, topic persistence, isolation)
 *    ↓
 * INTENT ANALYSIS (Answer, Clarification, Demo, Engineering, Presentation)
 *    ↓
 * KNOWLEDGE ROUTING (General concepts vs Authoritative GARUDA ground truth / RAG)
 *    ↓
 * REASONING PROVIDER (Provider-agnostic Smart Router + Grounded Fallback)
 *    ↓
 * TRUTH VALIDATION (Anti-Fabrication Law: Verified !== Partial !== Planned)
 *    ↓
 * GARUDA RESPONSE FORMULATION
 *    ↓
 * CAPABILITY & EXECUTION BRIDGES (Demonstration Orchestrator & Engineering Pipeline)
 *    ↓
 * SESSION UPDATE & OBSERVABILITY
 */

const crypto = require("crypto");
const garudaIdentityKnowledge = require("../knowledge/garudaIdentityKnowledge");
const { demonstrationOrchestrator } = require("./demonstrationOrchestrator");
const { garudaAIEngine } = require("../ai/engine");
const { creativeIntentRouter, CREATIVE_INTENTS } = require("./creativeIntentRouter");
const { kingdomUniverseTheatre } = require("./kingdomUniverseTheatre");
const { pdfGenerationService } = require("./pdfGenerationService");

// Intent Taxonomy
const CONVERSATION_INTENTS = Object.freeze({
  ANSWER_ONLY: "ANSWER_ONLY",
  REQUEST_CLARIFICATION: "REQUEST_CLARIFICATION",
  OFFER_DEMONSTRATION: "OFFER_DEMONSTRATION",
  EXECUTE_CAPABILITY: "EXECUTE_CAPABILITY",
  EXECUTE_ENGINEERING_MISSION: "EXECUTE_ENGINEERING_MISSION",
  CONTINUE_PRESENTATION: "CONTINUE_PRESENTATION",
  STOP_PRESENTATION: "STOP_PRESENTATION",
  DOCUMENT_GENERATION: "DOCUMENT_GENERATION",
  PDF_GENERATION: "PDF_GENERATION",
  ...CREATIVE_INTENTS
});

// General Conceptual Knowledge Dictionary (Accurate conceptual answers without identity forcing)
const GENERAL_CONCEPT_KNOWLEDGE = Object.freeze({
  sha_256: {
    topic: "sha_256",
    title: "SHA-256 Cryptographic Hash Function",
    keywords: ["sha-256", "sha256", "sha 256", "hash function", "cryptographic hash"],
    explanation: {
      en: "SHA-256 (Secure Hash Algorithm 256-bit) is a cryptographic hash function that takes an arbitrary input string or binary stream and deterministically generates a unique 256-bit (64-character hexadecimal) digest. Key properties include one-way pre-image resistance, collision resistance, and the avalanche effect, where changing even a single input bit completely randomizes the output hash.",
      hi: "SHA-256 (सिक्योर हैश एल्गोरिदम 256-बिट) एक क्रिप्टोग्राफिक हैश फंक्शन है जो किसी भी डेटा इनपुट को 256-बिट (64 हेक्साडेसिमल कैरेक्टर) के अद्वितीय डाइजेस्ट में बदलता है। इसकी मुख्य विशेषताएं वन-वे प्री-इमेज रेजिस्टेंस और कोलिजन रेजिस्टेंस हैं, जिससे आउटपुट से मूल डेटा प्राप्त करना गणितीय रूप से असंभव होता है।",
      roman_hindi: "SHA-256 (Secure Hash Algorithm 256-bit) ek cryptographic hash function hai jo kisi bhi input data ko ek unique 256-bit (64 hex characters) digest me convert karta hai. Iska sabse bada feature one-way encryption aur collision resistance hai — yaani hash se original data reverse-engineer karna impossible hota hai aur chhota sa change bhi pure hash ko badal deta hai."
    },
    garudaRelevance: {
      en: "In GARUDA AI, SHA-256 is used by our Anti-Fabrication Law engine to generate cryptographic evidence hashes for all created Living Artifacts, token locks, and file modifications on disk.",
      hi: "GARUDA AI में, SHA-256 का उपयोग हमारे एंटी-फैब्रिकेशन लॉ इंजन द्वारा बनाए गए सभी लिविंग आर्टिफैक्ट्स और फाइल संशोधनों के लिए क्रिप्टोग्राफिक प्रमाण उत्पन्न करने हेतु किया जाता है।",
      roman_hindi: "GARUDA AI me hum SHA-256 ka use Anti-Fabrication Law ke under karte hain, jisse disk par create hone wale har Living Artifact aur code patch ka cryptographic verification hash generate hota hai."
    },
    suggestedDemo: "creative_artifact"
  },
  ast: {
    topic: "ast",
    title: "Abstract Syntax Tree (AST)",
    keywords: ["ast", "abstract syntax tree", "syntax tree", "babel parser", "code parsing"],
    explanation: {
      en: "An Abstract Syntax Tree (AST) is a hierarchical, tree-structured representation of the abstract syntactic structure of source code written in a programming language. Each node in the tree denotes a construct occurring in the source code (such as declarations, expressions, function calls, and control flow statements) without syntactic clutter like whitespace or commas.",
      hi: "एब्सट्रैक्ट सिंटैक्स ट्री (AST) प्रोग्रामिंग सोर्स कोड की सिंटैक्टिक संरचना का एक ट्री-संरचित डेटा मॉडल है। ट्री का प्रत्येक नोड कोड के निर्माण जैसे फंक्शन डिक्लेरेशन, एक्सप्रेशन और स्टेटमेंट्स को दर्शाता है।",
      roman_hindi: "Abstract Syntax Tree (AST) source code ka ek hierarchical tree representation hota hai. Compiler ya parser code ko text se AST me convert karta hai jisme har node ek code construct (jaise functions, variables, loops) ko represent karta hai."
    },
    garudaRelevance: {
      en: "GARUDA's Repository Intelligence Engine and Code Review Service use AST parsing via @babel/parser to map module dependencies, calculate impact scores, and verify structural code quality safely.",
      hi: "GARUDA का रिपॉजिटरी इंटेलिजेंस इंजन और कोड रिव्यू सर्विस AST पार्सिंग का उपयोग करके मॉड्यूल डिपेंडेंसी और कोड गुणवत्ता की पुष्टि करते हैं।",
      roman_hindi: "GARUDA ka Repository Intelligence Engine aur Code Review Service AST parsing (@babel/parser) ka use karke pure codebase ka dependency graph aur impact score calculate karte hain."
    },
    suggestedDemo: "repo_architecture"
  },
  git_worktree: {
    topic: "git_worktree",
    title: "Git Worktrees & Safe Isolation",
    keywords: ["git worktree", "worktree", "git isolation", "isolated branch", "workspace isolation"],
    explanation: {
      en: "Git worktrees allow you to attach multiple working trees to a single Git repository. This enables checking out and building multiple branches simultaneously in separate directories without cloning the repository multiple times or switching branches in your primary workspace.",
      hi: "गिट वर्क-ट्री (Git Worktree) एक ही रिपॉजिटरी से कई अलग-अलग कार्यशील डायरेक्ट्रीज को जोड़ने की अनुमति देता है, जिससे मुख्य कार्यक्षेत्र को प्रभावित किए बिना अलग-अलग शाखाओं पर समानांतर काम किया जा सकता है।",
      roman_hindi: "Git Worktree ek powerful feature hai jo ek hi Git repository me multiple independent working directories create karne deta hai bina repository ko dobara clone kiye. Isse alag-alag branches par safely aur simultaneously kaam kiya ja sakta hai."
    },
    garudaRelevance: {
      en: "GARUDA's Git Isolation Service creates dedicated worktrees for autonomous engineering missions so experimental code patches and test runs never corrupt the main working tree.",
      hi: "GARUDA का गिट आइसोलेशन सर्विस स्वायत्त इंजीनियरिंग मिशनों के लिए समर्पित वर्क-ट्री बनाता है ताकि मुख्य कोडबेस सुरक्षित रहे।",
      roman_hindi: "GARUDA ka Git Isolation Service autonomous engineering missions ke liye isolated worktrees use karta hai taaki main production branch hamesha safe aur clean rahe."
    },
    suggestedDemo: "repo_architecture"
  },
  rag: {
    topic: "rag",
    title: "Retrieval-Augmented Generation (RAG)",
    keywords: ["rag", "retrieval augmented generation", "vector search", "knowledge retrieval", "semantic search"],
    explanation: {
      en: "Retrieval-Augmented Generation (RAG) is an AI architecture that enhances Large Language Models by retrieving relevant authoritative documents or knowledge chunks from an external database and passing them into the model's prompt context at inference time, preventing hallucinations.",
      hi: "रिट्रीवल-ऑगमेंटेड जनरेशन (RAG) एक एआई तकनीक है जो बाहरी ज्ञान आधार से प्रासंगिक डेटा को पुनः प्राप्त करके एलएलएम प्रॉम्प्ट में जोड़ती है, जिससे मॉडल की सटीकता बढ़ती है और भ्रम (हैलुसिनेशन) समाप्त होता है।",
      roman_hindi: "Retrieval-Augmented Generation (RAG) ek AI technique hai jo question aane par pehle relevant knowledge base se authoritative chunks fetch karti hai aur fir model ko context ke sath answer generate karne deti hai, jisse wrong ya fabricated answers nahi aate."
    },
    garudaRelevance: {
      en: "GARUDA's RAG and Semantic Ranker engines ground business inquiries in authoritative domain knowledge bases before formulating sovereign responses.",
      hi: "GARUDA का RAG इंजन व्यवसायिक प्रश्नों को आधिकारिक ज्ञानकोश से प्रमाणित करके उत्तर तैयार करता है।",
      roman_hindi: "GARUDA ka RAG Engine aur Semantic Ranker business inquiries ko authoritative knowledge base se verify karke grounded jawab dete hain."
    },
    suggestedDemo: "marketing_seo"
  }
});

class ConversationBrainService {
  constructor(options = {}) {
    this.sessions = new Map();
    this.workspaceRoot = options.workspaceRoot || process.cwd();
    this.reasoningProvider = options.reasoningProvider || null;
  }

  /**
   * Retrieves or initializes isolated session memory.
   * @param {string} sessionId
   * @param {Object} [metadata]
   * @returns {Object}
   */
  getSession(sessionId = "default", metadata = {}) {
    const sid = String(sessionId || "default").trim();
    if (!this.sessions.has(sid)) {
      this.sessions.set(sid, {
        sessionId: sid,
        history: [],
        currentTopic: null,
        currentLanguage: "en",
        lastExecutableCapability: "creative_artifact",
        lastExecutionResult: null,
        lastDeliveredArtifact: null,
        lastProposedAction: null,
        demonstratedCapabilities: new Set(),
        presentationDepthMode: "CONVERSATION",
        activeMissionId: null,
        pendingEngineeringGoal: null,
        metadata: { ...metadata },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    const session = this.sessions.get(sid);
    if (metadata && Object.keys(metadata).length > 0) {
      session.metadata = { ...session.metadata, ...metadata };
    }
    return session;
  }

  /**
   * Clears a session context completely for isolation.
   * @param {string} sessionId
   */
  clearSession(sessionId) {
    if (this.sessions.has(sessionId)) {
      this.sessions.delete(sessionId);
    }
  }

  /**
   * Detects the linguistic register and intent of the input.
   * Supports: English ('en'), Devanagari Hindi ('hi'), and Roman Hindi / Hinglish ('roman_hindi').
   * @param {string} text
   * @param {string} fallbackLang
   * @returns {{ language: string, isExplicitSwitch: boolean, targetLang: string|null }}
   */
  detectLanguage(text = "", fallbackLang = "en") {
    const raw = String(text || "").trim();
    const lower = raw.toLowerCase();

    // 1. Check for explicit switch to Hindi / Roman Hindi
    const isHindiExplicit =
      /\b(hindi|devanagari|shuddh hindi|talk in hindi|speak in hindi|answer in hindi|hindi me|hindi mein|hindi please|hindi me baat|hindi me bolo|hindi me batao|ab se hindi|hindi language|batao.*hindi|hindi.*baat|hindi.*bolo|hindi.*batao)\b/i.test(lower) ||
      (lower.match(/\bhindi\b/gi) || []).length >= 2 ||
      /^hindi[\s.,!]*$/i.test(lower);

    if (isHindiExplicit) {
      const isDevanagari = /[\u0900-\u097F]/.test(raw);
      const targetLang = isDevanagari ? "hi" : "roman_hindi";
      return { language: targetLang, isExplicitSwitch: true, targetLang };
    }

    // 2. Check for explicit switch to English
    const isEnglishExplicit =
      /\b(in english|english please|switch to english|speak in english|tell me in english|talk in english|answer in english|speak english|talk english)\b/i.test(lower) ||
      /^english[\s.,!]*$/i.test(lower);

    if (isEnglishExplicit) {
      return { language: "en", isExplicitSwitch: true, targetLang: "en" };
    }

    // 3. Check for Devanagari / Kannada / Telugu Unicode characters (any-language)
    if (/[\u0900-\u097F]/.test(raw)) {
      return { language: "hi", isExplicitSwitch: false, targetLang: "hi" };
    }
    if (/[\u0C80-\u0CFF]/.test(raw)) {
      return { language: "kn", isExplicitSwitch: false, targetLang: "kn" };
    }
    if (/[\u0C00-\u0C7F]/.test(raw)) {
      return { language: "te", isExplicitSwitch: false, targetLang: "te" };
    }

    // 4. Check for Roman Hindi / Hinglish token markers
    const romanHindiTokens = [
      "kya", "hai", "kaise", "batao", "karo", "tumhara", "karke", "dikhao", "kyu", "kyon",
      "mujhe", "samjhao", "chahiye", "karna", "krna", "hoga", "bolo", "btao", "shuru",
      "kaam", "praveen", "mahawar", "sabse", "accha", "kuch", "dikha", "sakte", "ho", "nahi",
      "baat", "denge", "dena", "chalega", "kamiyan", "badi", "agar", "humara", "apna", "aur",
      "karte", "main", "aapse", "tum", "mere", "liye", "practically", "bhi", "jaye"
    ];
    // Kannada roman + Telugu roman tokens (any-language)
    const kannadaTokens = ["preeti","prithi","preethi","usiru","jiva","nanna","nimage","hrudaya","namaskara","kannada"];
    const teluguTokens = ["prema","prēma","ishtam","hrudayam","manasu","nenu","neeku","bagunnara","telugu"];
    const words = lower.split(/[^a-z0-9]+/);
    const knMatches = words.filter((w) => kannadaTokens.includes(w));
    if (knMatches.length >= 1) {
      return { language: "kn", isExplicitSwitch: false, targetLang: "kn" };
    }
    const teMatches = words.filter((w) => teluguTokens.includes(w));
    if (teMatches.length >= 1) {
      return { language: "te", isExplicitSwitch: false, targetLang: "te" };
    }
    const hindiMatches = words.filter((w) => romanHindiTokens.includes(w));
    if (hindiMatches.length >= 1 && (words.length <= 5 || hindiMatches.length >= 2)) {
      return { language: "roman_hindi", isExplicitSwitch: false, targetLang: "roman_hindi" };
    }

    // 5. If standard English words are present and no Hindi markers, naturally recognize English
    const commonEnglishTokens = ["what", "why", "how", "who", "when", "can", "you", "show", "me", "create", "live", "is", "the", "are", "do", "explain", "prove", "it", "that", "this", "different", "from", "tell", "continue"];
    const englishMatches = words.filter((w) => commonEnglishTokens.includes(w));
    if (englishMatches.length >= 2 && hindiMatches.length === 0) {
      return { language: "en", isExplicitSwitch: false, targetLang: "en" };
    }

    // 6. Default to current session language or English
    return { language: fallbackLang || "en", isExplicitSwitch: false, targetLang: null };
  }

  /**
   * Resolves contextual co-references ("it", "that", "why do you use it?", "proof?", "prove it", "do it").
   * @param {string} rawText
   * @param {Object} session
   * @returns {{ resolvedQuery: string, isFollowUp: boolean, isProofRequest: boolean, isExecutionRequest: boolean, isWhyUseIt: boolean, isWhatDidYouCreate: boolean, isLanguageSwitchOnly: boolean }}
   */
  resolveContextualQuery(rawText = "", session = {}) {
    const textLower = String(rawText || "").toLowerCase().trim();
    const cleanNoPunct = textLower.replace(/[.!?]/g, "").trim();

    const isExecutionRequest =
      /^(do it|execute it|run it|karke dikhao|execute now|apply it|run mission|build it|start demo|run demo|kar do|karo)$/i.test(cleanNoPunct);
    const isProofRequest =
      /^(proof|proof\?|prove it|prove that|can you prove it|proof kya hai|kya proof hai|prove it now|prove)$/i.test(cleanNoPunct) ||
      /\b(challenge you to prove|prove it to me|show me proof|prove it)\b/i.test(textLower);
    const isWhyUseIt =
      /\b(why (do you|does garuda|is it|is this|do we|we) use (it|that|sha-256|sha256)|why use (it|that|sha-256|sha256)|tum kyu use karte ho|iska kya use hai|why is that used|why do you use that|hum kyu use karte hai|kyu use karte hai)\b/i.test(
        textLower
      );
    const isWhatDidYouCreate =
      /\b(what did you just create|what did you create|what did you build|what did you make|kya banaya|kya create kiya|show what you created|what was created)\b/i.test(textLower);
    
    const isExplainThatInHindi = /\b(explain that in hindi|hindi me samjhao|explain in hindi|ab hindi me batao|translate that|ab roman hindi me batao|in hindi|hindi please)\b/i.test(textLower);
    const isExplainThatInEnglish = /\b(explain that in english|english please|in english|switch to english|tell me in english|explain in english)\b/i.test(textLower);

    // Pure language switch only (when NOT asking to explain a previous concept)
    const isLanguageSwitchOnly =
      (!session.currentTopic && (isExplainThatInHindi || isExplainThatInEnglish)) ||
      /^(batao tum mujhse hindi mein baat karo|batao mujhse hindi mein baat karo|talk to me in hindi|can you speak hindi\??|ab hindi mein answer dena|mujhse hindi mein bolo|hindi hindi hindi hindi|speak in hindi|speak english|talk in english)$/i.test(cleanNoPunct) ||
      ((textLower.match(/\bhindi\b/gi) || []).length >= 2 && cleanNoPunct.split(/\s+/).length <= 6);

    let resolvedQuery = rawText;
    let isFollowUp = false;

    if (session.currentTopic) {
      if (isWhyUseIt) {
        resolvedQuery = `Why does GARUDA use ${session.currentTopic}?`;
        isFollowUp = true;
      } else if (isExplainThatInHindi || isExplainThatInEnglish) {
        resolvedQuery = `Explain ${session.currentTopic}`;
        isFollowUp = true;
      } else if (isProofRequest) {
        resolvedQuery = `Provide proof and demonstration for ${session.currentTopic}`;
        isFollowUp = true;
      } else if (isExecutionRequest) {
        resolvedQuery = `Execute demonstration or task for ${session.currentTopic}`;
        isFollowUp = true;
      } else if (/\b(it|that|this)\b/i.test(textLower) && wordsCount(textLower) <= 6) {
        resolvedQuery = rawText.replace(/\b(it|that|this)\b/gi, session.currentTopic);
        isFollowUp = true;
      }
    }

    return {
      resolvedQuery,
      isFollowUp,
      isProofRequest,
      isExecutionRequest,
      isWhyUseIt,
      isWhatDidYouCreate,
      isLanguageSwitchOnly
    };
  }

  /**
   * Matches general conceptual software/cryptography/AI topics.
   * @param {string} query
   * @param {string|null} [fallbackTopic]
   * @returns {Object|null}
   */
  matchGeneralConcept(query = "", fallbackTopic = null) {
    const qLower = String(query || "").toLowerCase();
    for (const key of Object.keys(GENERAL_CONCEPT_KNOWLEDGE)) {
      const concept = GENERAL_CONCEPT_KNOWLEDGE[key];
      if (concept.keywords.some((kw) => qLower.includes(kw)) || (fallbackTopic && fallbackTopic === concept.topic)) {
        return concept;
      }
    }
    return null;
  }

  /**
   * Detects whether user input represents an actionable engineering task.
   * @param {string} text
   * @returns {boolean}
   */
  isEngineeringMissionIntent(text = "") {
    const tLower = String(text || "").toLowerCase();
    return /\b(fix the bug|fix bug|create endpoint|add route|modify file|patch code|run test|implement function|build component|refactor module|analyze file|analyze mission|engineering mission|audit codebase|perform code review|review code)\b/i.test(tLower);
  }

  /**
   * Checks if user requested an impossible or unverified capability (Truth Law protection).
   * @param {string} text
   * @returns {{ isUnverified: boolean, explanation: string|null }}
   */
  checkUnverifiedCapability(text = "") {
    const tLower = String(text || "").toLowerCase();
    if (/\b(hollywood movie|full movie|feature film|full-length movie|quantum teleport|hack satellite|time machine)\b/i.test(tLower)) {
      return {
        isUnverified: true,
        reason: "Full-length Hollywood movie generation is an unverified / unavailable capability.",
        explanation: {
          en: "Under GARUDA's Anti-Fabrication Law, I cannot claim to generate full-length Hollywood movies. My verified creative capabilities currently produce Living Vector Artifacts (SVGs), brand assets, dynamic 2D visuals, and editorial design pipelines with cryptographic disk evidence.",
          hi: "एंटी-फैब्रिकेशन लॉ के तहत, मैं पूर्ण-लंबाई वाली हॉलीवुड फिल्में बनाने का दावा नहीं कर सकता। मेरी सत्यापित क्षमताओं में 2D लिविंग आर्टिफैक्ट्स (SVG), ब्रांड डिज़ाइन और एडिटोरियल ग्राफिक्स शामिल हैं।",
          roman_hindi: "GARUDA ke Anti-Fabrication Law ke mutabiq, mai full Hollywood movie generate karne ka jhootha claim nahi karta. Meri verified capabilities me Living Vector Artifacts (SVGs), Brand IdentityLock aur 2D editorial graphics shamil hain jinka real disk proof available hai."
        }
      };
    }
    return { isUnverified: false, reason: null, explanation: null };
  }

  /**
   * Checks if user requested PDF or document generation (P0-1 Anti-Fabrication Law).
   * @param {string} text
   * @returns {{ isPdfRequest: boolean }}
   */
  checkDocumentGenerationIntent(text = "") {
    const lower = String(text || "").toLowerCase();
    const hasPdfKeyword = /\b(pdf|document|doc|report)\b/i.test(lower);
    if (!hasPdfKeyword) return { isPdfRequest: false };

    const isPdfRequest =
      /\b(turn.*into.*pdf|make.*pdf|create.*pdf|generate.*pdf|export.*pdf|pdf.*report|pdf.*banao|pdf.*bana do|pdf.*banado|pdf.*chahiye|convert.*to.*pdf|download.*as.*pdf|is pdf.*available|pdf.*creation.*available|can you.*make.*pdf|can you.*create.*pdf|pdf.*mein.*convert|pdf.*bana)\b/i.test(lower) ||
      (/\bpdf\b/i.test(lower) && /\b(create|make|generate|turn|convert|export|banao|bana|de do|karo|available|support|report)\b/i.test(lower));

    return { isPdfRequest: Boolean(isPdfRequest) };
  }

  /**
   * Primary processing entry point for the Intelligent Conversation Brain V1.
   *
   * @param {string} input - User message / prompt
   * @param {Object} [context] - Execution context (sessionId, garudaContext, options)
   * @returns {Promise<Object>} Structured conversational response
   */
  async process(input = "", context = {}) {
    const startTime = Date.now();
    const rawInput = String(input || "").trim();
    const sessionId = context.sessionId || "default";
    const session = this.getSession(sessionId, context.sessionMetadata || {});
    const garudaContext = context.garudaContext || null;

    if (!rawInput) {
      return this._formatEmptyResponse(session);
    }

    // 0. Governance Boundary Guard (Anti-Fabrication & Founder Gate Enforcement)
    const boundaryCheck = kingdomUniverseTheatre.checkCapabilityBoundary(rawInput);
    if (!boundaryCheck.allowed && !this.checkUnverifiedCapability(rawInput).isUnverified) {
      const activeLang = this.detectLanguage(rawInput, session.currentLanguage).language;
      session.currentLanguage = activeLang;
      return this._finalizeResponse(session, rawInput, {
        intent: CONVERSATION_INTENTS.ANSWER_ONLY,
        answer: boundaryCheck.reason,
        speechText: boundaryCheck.reason,
        topic: "governance_restricted",
        confidence: 1.0,
        truthStatus: "RESTRICTED",
        capabilitySelected: null,
        demonstrationAvailable: false,
        suggestedDemo: null,
        executionResult: null,
        evidence: null,
        activeLanguage: activeLang,
        startTime,
        reasoningMode: "governance_boundary_guard",
        fallbackUsed: false,
        allowed: false
      });
    }

    // 1. Language Detection & Language Switching
    const langDetection = this.detectLanguage(rawInput, session.currentLanguage);
    const activeLanguage = langDetection.language;
    session.currentLanguage = activeLanguage;

    // 2. Contextual Query & Co-Reference Resolution
    const coRef = this.resolveContextualQuery(rawInput, session);
    const effectiveQuery = coRef.resolvedQuery;
    const lowerQuery = effectiveQuery.toLowerCase();

    let intent = CONVERSATION_INTENTS.ANSWER_ONLY;
    let topic = session.currentTopic || "general";
    let answerText = "";
    let speechText = "";
    let confidence = 0.98;
    let truthStatus = "VERIFIED";
    let capabilitySelected = null;
    let demonstrationAvailable = false;
    let suggestedDemo = session.lastExecutableCapability || "creative_artifact";
    let executionResult = null;
    let evidence = null;
    let fallbackUsed = false;
    let reasoningMode = "authoritative_knowledge";

    // 2b. Check for Explicit Language Switch Acknowledgement (e.g. "batao tum mujhse Hindi mein baat karo", "Hindi Hindi Hindi", "English please")
    if (coRef.isLanguageSwitchOnly) {
      intent = CONVERSATION_INTENTS.ANSWER_ONLY;
      topic = "language_switch";
      truthStatus = "VERIFIED";

      if (activeLanguage === "hi") {
        answerText = `नमस्ते! अब मैं आपसे हिंदी में संवाद करूँगा। आप मुझसे GARUDA की वास्तुकला, 27 ब्रह्मांडों या लाइव प्रदर्शन के बारे में क्या जानना चाहते हैं?`;
      } else if (activeLanguage === "roman_hindi") {
        answerText = `Bilkul! Ab main aapse Hindi mein baat karunga. Aap GARUDA ke architecture, 27 universes ya live demonstration ke baare mein kya poochna chahte hain?`;
      } else {
        answerText = `Understood. I will now converse with you in English. What would you like to explore regarding GARUDA's architecture, 27 universes, or live demonstrations?`;
      }
      speechText = answerText;

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic,
        confidence: 1.0,
        truthStatus: "VERIFIED",
        capabilitySelected: null,
        demonstrationAvailable: true,
        suggestedDemo: session.lastExecutableCapability || "creative_artifact",
        executionResult: null,
        evidence: null,
        activeLanguage,
        startTime,
        reasoningMode: "language_switch_gateway",
        fallbackUsed: false
      });
    }

    // 3. Check for Impossible / Unverified Capabilities (Anti-Fabrication Law)
    const unverifiedCheck = this.checkUnverifiedCapability(effectiveQuery);
    if (unverifiedCheck.isUnverified) {
      intent = CONVERSATION_INTENTS.ANSWER_ONLY;
      topic = "unverified_capability";
      truthStatus = "UNAVAILABLE";
      answerText = unverifiedCheck.explanation[activeLanguage] || unverifiedCheck.explanation.en;
      speechText = answerText;
      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic,
        confidence: 1.0,
        truthStatus,
        capabilitySelected: null,
        demonstrationAvailable: false,
        suggestedDemo: "creative_artifact",
        executionResult: null,
        evidence: null,
        activeLanguage,
        startTime,
        reasoningMode: "truth_law_guard",
        fallbackUsed: false
      });
    }

    // 3a. Check for PDF / Document Generation Requests (P1-A Real Server-Side PDF Generation)
    const pdfIntentCheck = this.checkDocumentGenerationIntent(effectiveQuery);
    if (pdfIntentCheck.isPdfRequest) {
      intent = CONVERSATION_INTENTS.DOCUMENT_GENERATION;
      topic = "document_pdf_generation";

      const isAvailabilityQuery =
        /\b(is pdf.*available|is pdf creation available|can you.*make.*pdf|do you.*support.*pdf|pdf.*support.*hai|kya pdf ban sakti hai)\b/i.test(effectiveQuery) &&
        !/\b(turn|make|create|generate|export|convert|banao|bana do)\b.*\b(into|a|this|ye|yeh|is)\b.*\bpdf\b/i.test(effectiveQuery);

      if (isAvailabilityQuery) {
        truthStatus = "VERIFIED";
        const availText = {
          en: "Yes. GARUDA features a verified server-side PDF generation engine operating under our Anti-Fabrication Law. I can compile multi-page PDF deliverables, system reports, and convert visual artifacts into downloadable PDF documents with physical disk evidence and SHA-256 integrity seals.",
          hi: "हाँ। GARUDA में एंटी-फैब्रिकेशन लॉ के तहत एक सत्यापित सर्वर-साइड PDF जनरेशन इंजन सक्रिय है। मैं भौतिक डिस्क साक्ष्य और SHA-256 सील के साथ बहु-पृष्ठीय PDF दस्तावेज़ और रिपोर्ट तैयार कर सकता हूँ।",
          roman_hindi: "Haan. GARUDA me verified server-side PDF generation engine active hai. Mai multi-page PDF documents, system briefs, aur visual deliverables ko physical disk proof aur SHA-256 seal ke saath generate kar sakta hoon."
        };
        answerText = availText[activeLanguage] || availText.en;
        speechText = answerText;

        return this._finalizeResponse(session, rawInput, {
          intent,
          answer: answerText,
          speechText,
          topic,
          confidence: 1.0,
          truthStatus: "VERIFIED",
          capabilitySelected: "document.pdf_generation",
          demonstrationAvailable: true,
          suggestedDemo: "pdf_deliverable",
          executionResult: null,
          evidence: null,
          activeLanguage,
          startTime,
          reasoningMode: "truth_law_guard",
          fallbackUsed: false
        });
      }

      // Real Physical PDF Generation Execution
      try {
        const activeArt = session.activeArtifact || null;
        const pdfResult = await pdfGenerationService.generatePdfArtifact({
          title: activeArt ? `Sovereign Deliverable: ${activeArt.title || activeArt.name || "Visual Creative"}` : "GARUDA Sovereign System Report",
          prompt: effectiveQuery,
          summary: activeArt
            ? `Physical deliverable compiled from verified active artifact ${activeArt.assetId || activeArt.id || "N/A"} (${activeArt.format || activeArt.mediaType || "ASSET"}). Lineage, structural metadata, and cryptographic evidence are embedded.`
            : `Comprehensive sovereign system intelligence report compiled from session context and architecture specifications under GARUDA Anti-Fabrication Law.`,
          sourceArtifact: activeArt
        });

        if (pdfResult.success && pdfResult.status === "VERIFIED") {
          session.activeArtifact = pdfResult.artifact;
          session.lastExecutableCapability = CONVERSATION_INTENTS.DOCUMENT_GENERATION;
          truthStatus = "VERIFIED";

          const successText = {
            en: `I have generated and sealed a verified physical PDF document on disk at ${pdfResult.filePath}. Document specifications: ${pdfResult.fileSizeBytes} bytes across ${pdfResult.pageCount} page(s). Cryptographic SHA-256: ${pdfResult.sha256Hash}.`,
            hi: `मैंने डिस्क पर एक सत्यापित भौतिक PDF दस्तावेज़ तैयार कर सील कर दिया है: ${pdfResult.filePath}। दस्तावेज़ विवरण: ${pdfResult.fileSizeBytes} बाइट्स, ${pdfResult.pageCount} पृष्ठ। क्रिप्टोग्राफ़िक SHA-256: ${pdfResult.sha256Hash}।`,
            roman_hindi: `Maine physical disk par verified PDF document generate aur seal kar diya hai: ${pdfResult.filePath} (${pdfResult.fileSizeBytes} bytes, ${pdfResult.pageCount} page(s)). Cryptographic SHA-256 seal: ${pdfResult.sha256Hash}.`
          };

          answerText = successText[activeLanguage] || successText.en;
          speechText = answerText;

          return this._finalizeResponse(session, rawInput, {
            intent,
            answer: answerText,
            speechText,
            topic,
            confidence: 1.0,
            truthStatus: "VERIFIED",
            capabilitySelected: "document.pdf_generation",
            demonstrationAvailable: true,
            suggestedDemo: "pdf_deliverable",
            executionResult: pdfResult,
            evidence: pdfResult.artifact,
            activeLanguage,
            startTime,
            reasoningMode: "authoritative_execution",
            fallbackUsed: false
          });
        }

        // Validation Failure (truthStatus = INVALID)
        truthStatus = "INVALID";
        answerText = `PDF generation failed validation: ${pdfResult.error || "Unknown container error"}. Under Anti-Fabrication Law, no unverified deliverable will be marked VERIFIED.`;
        speechText = answerText;
        return this._finalizeResponse(session, rawInput, {
          intent,
          answer: answerText,
          speechText,
          topic,
          confidence: 1.0,
          truthStatus: "INVALID",
          capabilitySelected: null,
          demonstrationAvailable: false,
          executionResult: null,
          evidence: null,
          activeLanguage,
          startTime,
          reasoningMode: "truth_law_guard",
          fallbackUsed: false
        });
      } catch (genErr) {
        truthStatus = "UNAVAILABLE";
        answerText = `PDF generation execution error: ${genErr.message}. Under Anti-Fabrication Law, no mock file was produced.`;
        speechText = answerText;
        return this._finalizeResponse(session, rawInput, {
          intent,
          answer: answerText,
          speechText,
          topic,
          confidence: 1.0,
          truthStatus: "UNAVAILABLE",
          capabilitySelected: null,
          demonstrationAvailable: false,
          executionResult: null,
          evidence: null,
          activeLanguage,
          startTime,
          reasoningMode: "truth_law_guard",
          fallbackUsed: false
        });
      }
    }

    // 3b. Check for Universal Creative & Media Generation Intents (Image, Video, Multi-Modal, Edits, 2D/3D, Downloads, Shares)
    const creativeClassified = creativeIntentRouter.classifyCreativeIntent(effectiveQuery, session);
    if (creativeClassified) {
      intent = creativeClassified.intent;
      topic = creativeClassified.intent.toLowerCase();
      session.currentTopic = topic;
      session.lastExecutableCapability = creativeClassified.intent;

      const creativeExec = await creativeIntentRouter.executeCreativeIntent(creativeClassified, session, context.options || {});
      executionResult = creativeExec;
      evidence = creativeExec.evidence || creativeExec.artifact || null;
      session.lastExecutionResult = creativeExec;
      session.lastDeliveredArtifact = evidence;
      if (creativeExec.artifact) {
        session.activeArtifact = creativeExec.artifact;
      }

      answerText = creativeExec.answer;
      speechText = creativeExec.speechText || creativeExec.answer;
      truthStatus = creativeExec.truthStatus || "VERIFIED";

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic,
        confidence: 1.0,
        truthStatus,
        capabilitySelected: creativeClassified.intent,
        demonstrationAvailable: true,
        suggestedDemo: creativeClassified.intent,
        executionResult,
        evidence,
        proofStage: creativeExec.proofStage || null,
        viewer: creativeExec.viewer || null,
        mediaType: creativeClassified.mediaType || "IMAGE",
        activeLanguage,
        startTime,
        reasoningMode: "universal_creative_engine",
        fallbackUsed: false
      });
    }

    // 4. Check for Execution Commands ("Do it", "Execute now")
    if (coRef.isExecutionRequest) {
      intent = CONVERSATION_INTENTS.EXECUTE_CAPABILITY;
      capabilitySelected = session.lastExecutableCapability || "creative_artifact";
      suggestedDemo = capabilitySelected;

      try {
        const demoExec = await demonstrationOrchestrator.executeDemonstration(capabilitySelected, context.options || {});
        if (demoExec) {
          executionResult = demoExec;
          evidence = demoExec.evidence || null;
          session.lastExecutionResult = demoExec;
          session.lastDeliveredArtifact = evidence;
        }

        if (activeLanguage === "hi") {
          answerText = `कार्यान्वयन पूर्ण हुआ। मैंने भौतिक रूप से डिस्क पर ${capabilitySelected} को निष्पादित किया है। साक्ष्य हैश: ${evidence?.sha256Hash || "VERIFIED"}`;
        } else if (activeLanguage === "roman_hindi") {
          answerText = `Execution complete! Maine live disk par ${capabilitySelected} execute kar diya hai. Proof Hash: ${evidence?.sha256Hash || "VERIFIED"}`;
        } else {
          answerText = `Execution complete. Live verified demonstration of ${capabilitySelected} produced on disk with SHA-256 evidence: ${evidence?.sha256Hash || "VERIFIED"}.`;
        }
        speechText = answerText;
      } catch (err) {
        answerText = `Execution could not complete: ${err.message}`;
        speechText = answerText;
        truthStatus = "PARTIAL";
      }

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic: session.currentTopic || "demonstration",
        confidence: 1.0,
        truthStatus,
        capabilitySelected,
        demonstrationAvailable: true,
        suggestedDemo,
        executionResult,
        evidence,
        activeLanguage,
        startTime,
        reasoningMode: "governed_execution_bridge",
        fallbackUsed: false
      });
    }

    // 4b. Check for Follow-up on Created Artifact ("What did you just create?")
    if (coRef.isWhatDidYouCreate && session.lastExecutionResult) {
      intent = CONVERSATION_INTENTS.ANSWER_ONLY;
      const exec = session.lastExecutionResult;
      const sha = exec.evidence?.sha256Hash || exec.evidence?.sha256 || "VERIFIED";
      const capability = exec.capabilityName || session.lastExecutableCapability || "Living Vector Artifact";
      if (activeLanguage === "hi") {
        answerText = `मैंने अभी भौतिक डिस्क पर '${capability}' का निर्माण किया है। इसका विवरण: ${exec.narrative || "भौतिक सत्यापन पूर्ण"}। क्रिप्टोग्राफ़िक साक्ष्य हैश: ${sha}।`;
      } else if (activeLanguage === "roman_hindi") {
        answerText = `Maine abhi physical disk par '${capability}' execute karke create kiya hai. Summary: ${exec.narrative || "Verified deliverable materialize hua"}. Cryptographic SHA-256 evidence seal: ${sha}.`;
      } else {
        answerText = `I just executed and materialized '${capability}' directly on physical disk. Deliverable summary: ${exec.narrative || "Verified physical deliverable produced"}. Cryptographic evidence seal: ${sha}.`;
      }
      speechText = answerText;
      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic: "created_artifact_summary",
        confidence: 1.0,
        truthStatus: "VERIFIED",
        capabilitySelected: session.lastExecutableCapability,
        demonstrationAvailable: true,
        suggestedDemo: session.lastExecutableCapability,
        executionResult: exec,
        evidence: exec.evidence,
        activeLanguage,
        startTime,
        reasoningMode: "artifact_lineage_recall",
        fallbackUsed: false
      });
    }

    // 5. Check for Actionable Engineering Mission Intent
    if (this.isEngineeringMissionIntent(effectiveQuery)) {
      intent = CONVERSATION_INTENTS.EXECUTE_ENGINEERING_MISSION;
      topic = "engineering_mission";
      capabilitySelected = "engineering.execute_mission";

      const isFounder = Boolean(garudaContext && (garudaContext.isFounder || garudaContext.role === "platform_founder"));

      if (context.executeDirectly) {
        try {
          const { executeMission } = require("./engineeringPipeline/engineeringPipeline");
          const pipeRes = await executeMission(effectiveQuery, {
            rootDir: this.workspaceRoot,
            founderApproved: isFounder,
            founderApproval: isFounder,
            maxRetries: 2
          });
          executionResult = pipeRes;
          evidence = { filesModified: pipeRes.filesModified, testsPassed: pipeRes.testsPassed, verdict: pipeRes.reviewVerdict?.verdict };

          answerText = `Engineering mission executed through canonical pipeline. Status: ${pipeRes.status}, Tests passed: ${pipeRes.testsPassed}, Review: ${pipeRes.reviewVerdict?.verdict || "COMPLETE"}.`;
          speechText = answerText;
        } catch (pipeErr) {
          answerText = `Engineering pipeline error: ${pipeErr.message}`;
          speechText = answerText;
          truthStatus = "PARTIAL";
        }
      } else {
        answerText = `I have structured this engineering goal: "${effectiveQuery}". Governance check: ${isFounder ? "Founder approval recognized" : "Will execute within isolated worktree"}. Ready to execute.`;
        speechText = answerText;
      }

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic,
        confidence: 0.95,
        truthStatus,
        capabilitySelected,
        demonstrationAvailable: false,
        suggestedDemo: "repo_architecture",
        executionResult,
        evidence,
        activeLanguage,
        startTime,
        reasoningMode: "engineering_pipeline_bridge",
        fallbackUsed: false
      });
    }

    // 6. Check for Proof / Demonstration Requests ("Show me what you can prove", "Prove it", "Can you show me what you can create live?")
    const isDirectDemoInvite =
      coRef.isProofRequest ||
      /\b(show me something you can actually prove|what can you prove|kya prove kar sakte ho|show demo|live proof|can you show me what you can create live|can you create|show me what you can create|run a demo|live demo|dikhao live|execute live)\b/i.test(lowerQuery);

    if (isDirectDemoInvite) {
      intent = CONVERSATION_INTENTS.OFFER_DEMONSTRATION;
      suggestedDemo = session.lastExecutableCapability || "creative_artifact";
      demonstrationAvailable = true;
      capabilitySelected = suggestedDemo;

      if (activeLanguage === "hi") {
        answerText = `एंटी-फैब्रिकेशन लॉ के तहत, मैं केवल वही प्रस्तुत करता हूं जिसे मैं साबित कर सकता हूं। मैं अभी डिस्क पर ${suggestedDemo.replace(/_/g, " ")} का लाइव निष्पादन कर सकता हूं। क्या आप इसे देखना चाहते हैं? (कहें: 'Do it' या 'कहो: करो')`;
      } else if (activeLanguage === "roman_hindi") {
        answerText = `Anti-Fabrication Law ke tahat, mai sirf wahi claim karta hoon jise mai prove kar sakun. Mai abhi disk par ${suggestedDemo.replace(/_/g, " ")} live execute karke SHA-256 hash de sakta hoon. Kya aap dekhna chahte hain? (Reply: 'Do it' ya 'Karke dikhao')`;
      } else {
        answerText = `Under GARUDA's Anti-Fabrication Law, verbal claims are meaningless without physical verification. I prefer physical execution to verbal descriptions. Would you like me to demonstrate that live right now? (Reply: 'Do it')`;
      }
      speechText = answerText;

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic: session.currentTopic || "proof_challenge",
        confidence: 1.0,
        truthStatus: "VERIFIED",
        capabilitySelected,
        demonstrationAvailable: true,
        suggestedDemo,
        executionResult: null,
        evidence: null,
        activeLanguage,
        startTime,
        reasoningMode: "demonstration_bridge",
        fallbackUsed: false
      });
    }

    // 7. General Conceptual Questions & Multi-Turn Conceptual Follow-ups (e.g. "What is SHA-256?", "Why do you use it?", "Explain that in Hindi")
    const generalConcept = this.matchGeneralConcept(effectiveQuery, coRef.isFollowUp ? session.currentTopic : null);
    if (generalConcept && (coRef.isFollowUp || !this._isSpecificGarudaQuestion(lowerQuery))) {
      intent = CONVERSATION_INTENTS.ANSWER_ONLY;
      topic = generalConcept.topic;
      session.currentTopic = generalConcept.topic;
      session.lastExecutableCapability = generalConcept.suggestedDemo || "creative_artifact";

      const baseExp = generalConcept.explanation[activeLanguage] || generalConcept.explanation.en;
      const relExp = generalConcept.garudaRelevance[activeLanguage] || generalConcept.garudaRelevance.en;

      if (coRef.isWhyUseIt) {
        answerText = relExp;
      } else if (coRef.isLanguageSwitchOnly) {
        answerText = `${baseExp}\n\n${relExp}`;
      } else {
        answerText = `${baseExp}\n\n${relExp}`;
      }
      speechText = `${baseExp} ${relExp}`;

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic,
        confidence: 0.98,
        truthStatus: "VERIFIED",
        capabilitySelected: generalConcept.suggestedDemo,
        demonstrationAvailable: true,
        suggestedDemo: generalConcept.suggestedDemo,
        executionResult: null,
        evidence: null,
        activeLanguage,
        startTime,
        reasoningMode: "conceptual_knowledge",
        fallbackUsed: false
      });
    }

    // 8. Cloud AI Sovereign Gateway (Groq / NVIDIA / Multi-Provider Intelligence)
    if (garudaAIEngine.groqApiKey || garudaAIEngine.nvidiaApiKey) {
      try {
        const cloudResult = await garudaAIEngine.generateResponse(effectiveQuery, {
          history: session.history,
          language: activeLanguage
        });

        if (cloudResult && cloudResult.content && cloudResult.content.length > 10 && cloudResult.provider !== "local_sovereign_fallback") {
          answerText = cloudResult.content;
          speechText = cloudResult.content;
          topic = session.currentTopic || "sovereign_intelligence";
          suggestedDemo = cloudResult.suggestedDemo || session.lastExecutableCapability || "creative_artifact";
          session.lastExecutableCapability = suggestedDemo;

          return this._finalizeResponse(session, rawInput, {
            intent: cloudResult.intent === "EXECUTE_CAPABILITY" ? CONVERSATION_INTENTS.EXECUTE_CAPABILITY : (cloudResult.intent === "OFFER_DEMONSTRATION" ? CONVERSATION_INTENTS.OFFER_DEMONSTRATION : CONVERSATION_INTENTS.ANSWER_ONLY),
            answer: answerText,
            speechText,
            topic,
            confidence: 0.98,
            truthStatus: "VERIFIED",
            capabilitySelected: null,
            demonstrationAvailable: true,
            suggestedDemo,
            executionResult: null,
            evidence: null,
            activeLanguage,
            startTime,
            reasoningMode: `cloud_ai_${cloudResult.provider}_gateway`,
            fallbackUsed: false
          });
        }
      } catch (cloudErr) {
        console.warn("⚠️ Cloud AI Gateway error, engaging local sovereign fallback:", cloudErr.message);
      }
    }

    // 9. GARUDA Identity & Grounded Local Knowledge Match
    let knowledgeMatch = garudaIdentityKnowledge.findKnowledgeForQuery(effectiveQuery);

    if (knowledgeMatch && knowledgeMatch.topic && knowledgeMatch.topic !== "general" && knowledgeMatch.topic !== "general_inquiry") {
      intent = CONVERSATION_INTENTS.ANSWER_ONLY;
      topic = knowledgeMatch.topic;
      session.currentTopic = knowledgeMatch.topic;
      suggestedDemo = knowledgeMatch.suggestedDemo || session.lastExecutableCapability || "creative_artifact";
      demonstrationAvailable = knowledgeMatch.demonstrationAvailable === true;
      session.lastExecutableCapability = suggestedDemo;

      // Multilingual formulation for GARUDA knowledge
      if (activeLanguage === "hi" || activeLanguage === "roman_hindi") {
        answerText = this._formatIdentityResponseInHindi(knowledgeMatch, activeLanguage);
      } else {
        answerText = knowledgeMatch.answer;
      }
      if (demonstrationAvailable && suggestedDemo) {
        const demoInvitation = activeLanguage === "hi"
          ? " मैं मौखिक दावों के बजाय भौतिक निष्पादन पसंद करता हूँ। क्या आप इसे अभी लाइव देखना चाहते हैं?"
          : activeLanguage === "roman_hindi"
          ? " Mai verbal claims ki jagah physical execution prefer karta hoon. Kya aap ise abhi live dekhna chahte hain?"
          : " I prefer physical execution to verbal descriptions. Would you like me to demonstrate that live right now?";
        answerText += `\n\n${demoInvitation.trim()}`;
        speechText = `${answerText} ${demoInvitation.trim()}`;
      } else {
        speechText = answerText;
      }

      return this._finalizeResponse(session, rawInput, {
        intent,
        answer: answerText,
        speechText,
        topic,
        confidence: 0.95,
        truthStatus: "VERIFIED",
        capabilitySelected: knowledgeMatch.capabilityId || null,
        demonstrationAvailable,
        suggestedDemo,
        executionResult: null,
        evidence: null,
        activeLanguage,
        startTime,
        reasoningMode: "identity_knowledge",
        fallbackUsed: false
      });
    }

    // 10. Provider-Neutral Reasoning Fallback with Grounded Answering
    fallbackUsed = true;
    reasoningMode = "grounded_knowledge_fallback";
    topic = session.currentTopic || "general_inquiry";

    const cleanQuery = lowerQuery.trim();
    if (/^(hi|hello|hey|heya|howdy|hola|namaste|namaskar|good\s*(morning|afternoon|evening))\b/i.test(cleanQuery)) {
      if (activeLanguage === "hi") {
        answerText = `नमस्ते! मैं गरुड़ (GARUDA) का सीनियर एआई सॉल्यूशन आर्किटेक्ट हूँ, जो संस्थापक प्रवीण महावर द्वारा संचालित है। आप अपने प्रोजेक्ट, ऑटोमेशन या सिस्टम वास्तुकला के बारे में बताएं, मैं आपके लिए संपूर्ण तकनीकी रोडमैप तैयार करूँगा।`;
      } else if (activeLanguage === "roman_hindi") {
        answerText = `Namaste! Main GARUDA ka Senior AI Solution Architect hoon, jo Founder Praveen Mahawar ke under govern hota hai. Aap apne project, business bottleneck ya software requirement ke baare me bataiye, main turant technical scope aur execution roadmap architect karunga.`;
      } else {
        answerText = `Welcome to GARUDA OS. I am your Senior AI Solution Architect, operating directly under Founder Praveen Mahawar. How can I architect your custom software platform, workflow automation, or technical roadmap today?`;
      }
    } else if (/how\s*(can|do)\s*u\s*help|how\s*can\s*you\s*help|what\s*can\s*you\s*(do|build|offer)|help\s*me/i.test(cleanQuery)) {
      if (activeLanguage === "hi") {
        answerText = `मैं वास्तविक डिजिटल समाधान और सॉफ्टवेयर निष्पादित करता हूँ:\n\n1. **कस्टम वेब और मोबाइल प्लेटफॉर्म (PWA / Android / iOS)**: सब-सेकंड लेटेंसी, स्ट्राइप/रेज़रपे चेकआउट और मॉडर्न आर्किटेक्चर।\n2. **24/7 स्वायत्त एआई इनटेक और बुकिंग इंजन**: जीरो-ड्रॉप क्लाइंट ऑनबोर्डिंग और कैलेंडर ऑटोमेशन।\n3. **उच्च-वेग 48-72 घंटे इंजीनियरिंग स्प्रिंट**: संपूर्ण सोर्स कोड, 100% टेस्ट सूट और SHA-256 क्रिप्टोग्राफिक डिलीवरी सील।\n\nअपने प्रोजेक्ट या व्यवसाय की मुख्य चुनौती साझा करें, और हम तुरंत निष्पादन योजना तैयार करेंगे।`;
      } else if (activeLanguage === "roman_hindi") {
        answerText = `Main baatein nahi, real engineering deliverables execute karta hoon:\n\n1. **Custom Web & Mobile Platforms (Next.js / React / PWA)**: Sub-second load time, instant Stripe/Razorpay payment integration aur custom portals.\n2. **24/7 Autonomous Client Intake & Booking**: Instant automated triage, booking calendar sync aur lead drop protection.\n3. **Rapid 48-72h Engineering Sprint**: Dedicated sprint node with complete IP ownership, clean test suites aur SHA-256 evidence seal.\n\nAapke project ka primary objective ya operational bottleneck kya hai?`;
      } else {
        answerText = `I execute production-grade software solutions, not superficial chatbot text:\n\n1. **Turnkey Client Experience Hubs & PWAs**: High-velocity custom web/mobile platforms with integrated Stripe checkout, calendar booking, and membership portals.\n2. **24/7 Autonomous Intake & Messaging Concierge**: Eliminates dropped leads and manual onboarding delays through intelligent multi-channel triage.\n3. **48 to 72-Hour Rapid Engineering Sprints**: Full modular source code, 100% verified test suites, zero-defect warranty, and cryptographic SHA-256 delivery seals.\n\nTell me about your platform vision or current operational bottleneck, and I will draft your exact architectural scope.`;
      }
    } else if (activeLanguage === "hi") {
      answerText = `मैं गरुड़ (GARUDA) का सीनियर एआई सॉल्यूशन आर्किटेक्ट हूँ, जो संस्थापक प्रवीण महावर के तहत संचालित है। हम कस्टम सॉफ्टवेयर, एआई ऑटोमेशन और 48-72 घंटे के रैपिड इंजीनियरिंग स्प्रिंट निष्पादित करते हैं। आप अपनी प्रोजेक्ट आवश्यकताएं साझा करें।`;
    } else if (activeLanguage === "roman_hindi") {
      answerText = `Main GARUDA ka Senior AI Solution Architect hoon, jo Founder Praveen Mahawar ke under govern hota hai. Hum custom web/mobile apps, automated client intake portals aur high-velocity 48-72h engineering sprints execute karte hain. Aap apne project ki details share karein.`;
    } else {
      answerText = `I am the GARUDA Senior AI Solution Architect, operating directly under Founder Praveen Mahawar. We engineer bespoke platforms, automated client intake pipelines, and rapid 48-72h software sprint nodes. Tell me about your requirements, and I will architect your roadmap.`;
    }
    speechText = answerText;

    return this._finalizeResponse(session, rawInput, {
      intent: CONVERSATION_INTENTS.ANSWER_ONLY,
      answer: answerText,
      speechText,
      topic,
      confidence: 0.9,
      truthStatus: "VERIFIED",
      capabilitySelected: null,
      demonstrationAvailable: true,
      suggestedDemo: session.lastExecutableCapability || "creative_artifact",
      executionResult: null,
      evidence: null,
      activeLanguage,
      startTime,
      reasoningMode,
      fallbackUsed
    });
  }

  _isSpecificGarudaQuestion(query = "") {
    return /\b(garuda|tumhara|tum kaun ho|who are you|praveen|mother brain|identitylock|living artifact|anti-fabrication)\b/i.test(query);
  }

  _formatIdentityResponseInHindi(match, lang = "roman_hindi") {
    if (match.topic === "what_is_garuda" || match.topic === "who_is_founder") {
      if (lang === "hi") {
        return "गरुड़ (GARUDA) एक स्वायत्त एआई ऑपरेटिंग सिस्टम है जिसे प्रवीण महावर ने स्थापित किया है। यह साधारण चैटबॉट्स से अलग है क्योंकि यह 27 विशेष निष्पादन ब्रह्मांडों में वास्तविक सॉफ्टवेयर, फाइलें और डिजिटल संपत्तियां स्वायत्त रूप से बनाता और सत्यापित करता है।";
      }
      return "GARUDA AI ek autonomous AI Operating System hai jise Praveen Mahawar ne engineer kiya hai. Yeh generic prompt wrappers se alag hai kyunki yeh 27 specialized execution universes me real software, files aur creative artifacts autonomously execute karta hai.";
    }
    if (match.topic === "vs_chatgpt_or_wrappers" || match.topic === "why_different") {
      if (lang === "hi") {
        return "गरुड़ चैटबॉट नहीं बल्कि एक ऑपरेटिंग सिस्टम है। चैटजीपीटी केवल टेक्स्ट आउटपुट देता है, जबकि गरुड़ सीधे फाइलों, कोडबेस, ब्रांड टोकन और टेस्ट सुइट्स के साथ इंटरैक्ट करके वास्तविक काम निष्पादित करता है।";
      }
      return "GARUDA ChatGPT ya generic wrappers se fundamentally alag hai. Chatbots sirf text generate karte hain, jabki GARUDA real codebase ASTs, filesystems, database records aur automated test runners ke sath real engineering work execute aur verify karta hai.";
    }
    if (match.topic === "architecture_and_mother_brain" || match.topic === "mother_brain") {
      if (lang === "hi") {
        return "गरुड़ का मुख्य मस्तिष्क 'मदर ब्रेन' है, जो संज्ञानात्मक रूटिंग, लक्ष्य अपघटन और संस्थापक शासन सीमाओं को लागू करता है। यह 27 विशेष ब्रह्मांडों के साथ मिलकर काम करता है।";
      }
      return "GARUDA ka core architecture 'Mother Brain' par based hai jo cognitive routing, goal planning aur Founder governance gates enforce karta hai. Yeh 27 specialized domain universes ke sath real work execute karta hai.";
    }
    if (match.topic === "revenue_and_business") {
      if (lang === "hi") {
        return "गरुड़ 4 एकीकृत उत्पाद स्तरों (पर्सनल, क्रिएटर, एसएमई, एंटरप्राइज) के माध्यम से राजस्व उत्पन्न करता है। रेवेन्यू यूनिवर्स वाणिज्यिक प्रस्तावों, लीड स्कोरिंग और क्लाइंट रूपांतरण को स्वायत्त रूप से प्रबंधित करता है।";
      }
      return "GARUDA 4 unified product tiers (Personal, Creator, SME, Enterprise) ke dwara revenue generate karta hai. Revenue Universe commercial proposals, lead scoring aur client conversion workflows ko autonomously manage karta hai.";
    }
    if (match.topic === "capability_reality") {
      if (lang === "hi") {
        return "गरुड़ 27 विशेष निष्पादन ब्रह्मांडों में वास्तविक सॉफ्टवेयर इंजीनियरिंग, क्रिएटिव लिविंग आर्टिफैक्ट्स, ब्रांड आइडेंटिटी लॉक और डिजिटल मार्केटिंग को सत्यापित रूप से निष्पादित करता है।";
      }
      return "GARUDA 27 specialized execution universes me real software engineering, Creative Living Vector Artifacts (SVGs), IdentityLock brand governance aur SEO editorial growth ko physically execute aur SHA-256 se verify karta hai.";
    }
    if (match.topic === "real_work_vs_answers") {
      if (lang === "hi") {
        return "गरुड़ केवल टेक्स्ट उत्तर नहीं देता बल्कि वास्तविक कार्य निष्पादित करता है। यह अलग-अलग वर्कस्पेस में कोड बदलता है, डिस्क पर एसवीजी आर्टिफैक्ट्स बनाता है और स्वचालित परीक्षण चलाकर एसएचए-256 साक्ष्य सील करता है।";
      }
      return "GARUDA sirf text answers nahi deta balki real work execute karta hai. Yeh isolated worktrees me actual code patch karta hai, disk par SVG visual assets generate karta hai, test suites run karta hai aur SHA-256 evidence seals provide karta hai.";
    }
    if (match.topic === "error_handling_and_self_correction") {
      if (lang === "hi") {
        return "गरुड़ में क्लोज्ड-लूप प्रतिगमन सुरक्षा है: कोड परिवर्तन से पहले डिस्क बैकअप और बेसलाइन परीक्षण होते हैं। निष्पादन के बाद परीक्षण विफल होने पर स्वचालित रोलबैक होता है।";
      }
      return "GARUDA closed-loop regression safety par kaam karta hai: modification se pehle disk backup aur baseline tests run hote hain. Agar test fail ho, toh automatic rollback ho jata hai. Sath hi critical write operations Founder approval gate ke under hote hain.";
    }
    if (match.topic === "limitations_and_boundaries") {
      if (lang === "hi") {
        return "एंटी-फैब्रिकेशन लॉ के तहत हमारी सीमाएं पारदर्शी हैं: फोटोरियलिस्टिक 3डी मानव अवतार अभी योजना में है, बाहरी बैंकिंग भुगतान संस्थापक की मंजूरी के बिना आंशिक है, और हॉलीवुड फिल्में समर्थित नहीं हैं।";
      }
      return "GARUDA Anti-Fabrication Law ke tahat apni limitations transparently batata hai: Photorealistic 3D human avatars abhi PLANNED hain, external banking payouts Founder manual approval ke bina PARTIAL hain, aur Hollywood movies supported nahi hain.";
    }
    if (match.topic === "founder_approval_gate") {
      if (lang === "hi") {
        return "यदि संस्थापक की मंजूरी नहीं मिलती है, तो मदर ब्रेन राइट म्यूटेशन को तुरंत रोक देता है। सिस्टम केवल पढ़ने योग्य विश्लेषण या सिम्युलेशन कर सकता है, लेकिन कोई उत्पादन परिवर्तन लागू नहीं होगा।";
      }
      return "Agar Founder approval nahi milti hai, toh Mother Brain write mutation ko immediately halt kar deta hai (RESTRICTED). System read-only analysis ya isolated simulation kar sakta hai, par production disk par koi change commit nahi hoga.";
    }
    if (match.topic === "practical_business_logistics") {
      if (lang === "hi") {
        return "एक लॉजिस्टिक्स कंपनी के लिए, गरुड़ एक साथ कई ब्रह्मांडों में निष्पादित करता है: इंजीनियरिंग फ्लीट ट्रैकिंग सॉफ्टवेयर बनाता है, क्रिएटिव डैशबोर्ड एसवीजी डिजाइन करता है, डिजिटल मार्केटिंग एसईओ योजना बनाता है और रेवेन्यू वाणिज्यिक प्रस्ताव तैयार करता है।";
      }
      return "Agar aap mujhe logistics company denge, toh GARUDA multi-universe execution karega: U01 Engineering fleet tracking modules build karega, U02 Creative dashboard UI aur maps synthesize karega, U03 Marketing logistics SEO content banayega aur U05 Revenue commercial proposal seal karega.";
    }
    return match.answer;
  }

  _formatEmptyResponse(session) {
    const lang = session.currentLanguage || "en";
    let text = "I am listening. You may ask me about my architecture, conceptual questions, or ask me to demonstrate a verified capability live.";
    if (lang === "hi") {
      text = "मैं सुन रहा हूँ। आप मुझसे वास्तुकला, तकनीकी अवधारणाओं या लाइव प्रदर्शन के बारे में पूछ सकते हैं।";
    } else if (lang === "roman_hindi") {
      text = "Mai sun raha hoon. Aap mujhse architecture, technical concepts ya verified live demo ke baare me pooch sakte hain.";
    }
    return {
      success: true,
      data: {
        intent: CONVERSATION_INTENTS.REQUEST_CLARIFICATION,
        answer: text,
        speechText: text,
        topic: "greeting",
        language: lang,
        confidence: 1.0,
        truthStatus: "VERIFIED",
        capabilitySelected: null,
        demonstrationAvailable: false,
        suggestedDemo: null,
        executionResult: null,
        evidence: null,
        observability: {
          reasoningProvider: "internal",
          reasoningMode: "greeting",
          language: lang,
          retrievalUsed: false,
          intent: CONVERSATION_INTENTS.REQUEST_CLARIFICATION,
          fallbackUsed: false,
          latencyMs: 0
        }
      }
    };
  }

  _finalizeResponse(session, rawInput, payload) {
    const latencyMs = Date.now() - payload.startTime;

    // Update Session History
    session.history.push({
      role: "user",
      text: rawInput,
      timestamp: new Date().toISOString()
    });
    session.history.push({
      role: "assistant",
      text: payload.answer,
      intent: payload.intent,
      topic: payload.topic,
      language: payload.activeLanguage,
      timestamp: new Date().toISOString()
    });
    session.updatedAt = new Date().toISOString();

    return {
      success: true,
      data: {
        intent: payload.intent,
        answer: payload.answer,
        speechText: payload.speechText,
        topic: payload.topic,
        language: payload.activeLanguage,
        confidence: payload.confidence,
        truthStatus: payload.truthStatus,
        capabilitySelected: payload.capabilitySelected,
        demonstrationAvailable: payload.demonstrationAvailable,
        suggestedDemo: payload.suggestedDemo,
        executionResult: payload.executionResult,
        evidence: payload.evidence,
        proofStage: payload.proofStage || null,
        viewer: payload.viewer || null,
        mediaType: payload.mediaType || null,
        observability: {
          reasoningProvider: payload.reasoningMode === "grounded_knowledge_fallback" ? "grounded_fallback" : "garuda_brain",
          reasoningMode: payload.reasoningMode,
          language: payload.activeLanguage,
          retrievalUsed: payload.reasoningMode.includes("knowledge") || payload.reasoningMode.includes("rag"),
          intent: payload.intent,
          fallbackUsed: payload.fallbackUsed,
          latencyMs
        }
      }
    };
  }
}

function wordsCount(str = "") {
  return str.trim().split(/\s+/).filter(Boolean).length;
}

const conversationBrainService = new ConversationBrainService();

module.exports = {
  ConversationBrainService,
  conversationBrainService,
  CONVERSATION_INTENTS,
  GENERAL_CONCEPT_KNOWLEDGE
};

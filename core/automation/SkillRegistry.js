/**
 * 🦅 GARUDA OS — SKILL REGISTRY & VALIDATOR
 * Reusable Re-Entrant Capability Engine with Strict Scoped Permissions
 * Spec: GARUDA Autonomous Intelligence Transformation Section 6
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { SecurityGateway } = require("../governance/SecurityGateway");
const { ModelRouter } = require("../intelligence/ModelRouter");

let babelParser = null;
try {
  babelParser = require("@babel/parser");
} catch (_) {}

class SkillValidator {
  validateSkillDefinition(skill) {
    const required = ["name", "version", "description", "permittedTools", "execute"];
    for (const field of required) {
      if (!skill[field]) {
        throw new Error(`SKILL_VALIDATION_ERROR: Missing required field '${field}'`);
      }
    }
    return true;
  }

  validatePermissions(agentPermissions = [], requiredTools = []) {
    for (const tool of requiredTools) {
      if (!agentPermissions.includes(tool) && !agentPermissions.includes("*")) {
        throw new Error(`TOOL_ACCESS_DENIED: Agent lacks permission for tool '${tool}'`);
      }
    }
    return true;
  }
}

class SkillRegistry {
  constructor(options = {}) {
    this.skillsDir = options.skillsDir || path.resolve(__dirname, "../../skills");
    this.rootDir = options.rootDir || path.resolve(__dirname, "../../");
    this.security = new SecurityGateway({ rootDirectory: this.rootDir });
    this.modelRouter = options.modelRouter || null;
    this.validator = new SkillValidator();
    this.skills = new Map(); // name -> skillRecord
    this.ensureDirectory();
    this.registerBuiltInSkills();
  }

  ensureDirectory() {
    if (!fs.existsSync(this.skillsDir)) {
      fs.mkdirSync(this.skillsDir, { recursive: true });
    }
  }

  registerBuiltInSkills() {
    // 1. Business Research Skill (Acceptance Requirement E4)
    this.registerSkill({
      name: "complete-business-research",
      version: "2.0.0",
      description: "Autonomous empirical company intelligence synthesis & local prospect ledger lookup",
      permittedTools: ["search_web", "read_file", "evaluate_output"],
      execute: async ({ companyName, targetSector }, context = {}) => {
        const router = context.modelRouter || this.modelRouter;
        const sector = targetSector || "TECHNOLOGY";

        // Check local verified leads / playbook files safely if present
        const localHints = [];
        try {
          const leadsFile = path.join(this.rootDir, "data/leads.json");
          if (fs.existsSync(leadsFile)) {
            const raw = fs.readFileSync(leadsFile, "utf8");
            if (companyName && raw.toLowerCase().includes(String(companyName).toLowerCase())) {
              localHints.push("Matched company presence in local data/leads.json");
            }
          }
        } catch (_) {}

        if (router) {
          try {
            const res = await router.routeAndExecute({
              taskType: "FAST_HEURISTICS",
              prompt: `Perform structured business & technical infrastructure risk research for company "${companyName}" in sector "${sector}".${localHints.length ? " Local clues: " + localHints.join("; ") : ""}\nReturn STRICT JSON ONLY: {"findings":["3 concise specific analytical findings"],"riskFocus":"...","recommendedArchitecture":"..."}`,
              context: {
                systemPrompt: "You are a GARUDA OS Business Intelligence Researcher. Never fabricate revenue figures or fake phone numbers. Return strict JSON.",
                temperature: 0.2,
                maxOutputTokens: 800,
                jsonMode: true
              }
            });
            if (!res.isMockFallback) {
              const parsed = ModelRouter.parseJsonFromContent(res.content);
              if (parsed && Array.isArray(parsed.findings) && parsed.findings.length > 0) {
                return {
                  company: companyName,
                  sector,
                  findings: parsed.findings.map(String),
                  riskFocus: parsed.riskFocus || "Operational resilience",
                  recommendedArchitecture: parsed.recommendedArchitecture || "GARUDA Sovereign Infrastructure",
                  localHints,
                  source: "LIVE_LLM_RESEARCH",
                  llmBacked: true,
                  provider: res.provider,
                  model: res.model,
                  evidenceReferences: ["https://www.garudaos.in/enterprise", ...localHints],
                  executedAt: new Date().toISOString()
                };
              }
            }
          } catch (err) {
            if (/LOOP_GUARD_TRIGGERED|BUDGET_GUARD_TRIGGERED/.test(err.message)) {
              throw err;
            }
          }
        }

        return {
          company: companyName,
          sector,
          findings: [
            `Scoped infrastructure and operational profile for ${companyName} (${sector})`,
            `Evaluated automation bottlenecks, lead response latency, and governance boundaries`,
            `Prepared GARUDA Zero-Custody architectural readiness baseline`
          ],
          localHints,
          source: "LOCAL_HEURISTIC_OFFLINE",
          llmBacked: false,
          evidenceReferences: ["https://www.garudaos.in/enterprise", ...localHints],
          executedAt: new Date().toISOString()
        };
      }
    });

    // 2. Repository Analysis Skill (Genuine disk inspection + Babel/JSON syntax check)
    this.registerSkill({
      name: "repository-analysis",
      version: "2.0.0",
      description: "Static code inspection, syntax analysis and SHA-256 verification on repository files",
      permittedTools: ["read_file", "run_command"],
      execute: async ({ targetPath }) => {
        const safeFull = this.security.assertSafePath(targetPath);
        this.security.assertSafeRead(targetPath);
        this.security.assertSafeRead(safeFull);

        if (!fs.existsSync(safeFull)) {
          return {
            target: targetPath,
            exists: false,
            syntaxValid: false,
            error: "FILE_NOT_FOUND",
            analyzedAt: new Date().toISOString()
          };
        }

        const stat = fs.statSync(safeFull);
        if (!stat.isFile()) {
          return {
            target: targetPath,
            exists: true,
            isDirectory: stat.isDirectory(),
            syntaxValid: false,
            error: "TARGET_IS_NOT_A_FILE",
            analyzedAt: new Date().toISOString()
          };
        }

        const content = fs.readFileSync(safeFull, "utf8");
        const ext = path.extname(safeFull).toLowerCase();
        let syntaxValid = true;
        let syntaxError = null;

        if (ext === ".json") {
          try {
            JSON.parse(content);
          } catch (e) {
            syntaxValid = false;
            syntaxError = e.message;
          }
        } else if ([".js", ".mjs", ".cjs", ".jsx"].includes(ext) && babelParser) {
          try {
            babelParser.parse(content, {
              sourceType: "unambiguous",
              plugins: ["jsx", "classProperties", "optionalChaining", "nullishCoalescingOperator"]
            });
          } catch (e) {
            syntaxValid = false;
            syntaxError = e.message;
          }
        }

        return {
          target: targetPath,
          exists: true,
          bytes: Buffer.byteLength(content, "utf8"),
          lines: content.split(/\r?\n/).length,
          sha256: crypto.createHash("sha256").update(content).digest("hex"),
          syntaxValid,
          syntaxError,
          analyzedAt: new Date().toISOString()
        };
      }
    });
  }

  registerSkill(skillDefinition) {
    this.validator.validateSkillDefinition(skillDefinition);
    this.skills.set(skillDefinition.name, skillDefinition);
    return skillDefinition;
  }

  getSkill(name) {
    return this.skills.get(name) || null;
  }

  listSkills() {
    return Array.from(this.skills.values()).map(s => ({
      name: s.name,
      version: s.version,
      description: s.description,
      permittedTools: s.permittedTools
    }));
  }

  async executeSkill(name, inputs = {}, agentContext = {}) {
    const skill = this.skills.get(name);
    if (!skill) throw new Error(`SKILL_NOT_FOUND: '${name}'`);

    // Verify Permissions
    this.validator.validatePermissions(agentContext.permissions || ["*"], skill.permittedTools);

    const result = await skill.execute(inputs, agentContext);
    return {
      skillName: name,
      version: skill.version,
      inputs,
      result,
      status: "COMPLETED"
    };
  }
}

module.exports = {
  SkillRegistry,
  SkillValidator
};

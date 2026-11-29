import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

export default createJestConfig({
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/unit/**/*.test.ts"],
  coverageProvider: "v8",
  collectCoverageFrom: ["lib/registration-rules.ts"],
  coverageDirectory: "reports/coverage",
  coverageReporters: ["text", "html", "json-summary"],
});

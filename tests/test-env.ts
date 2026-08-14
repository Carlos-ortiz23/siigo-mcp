interface TestEnvShape {
  SIIGO_USERNAME: string;
  SIIGO_ACCESS_KEY: string;
  SIIGO_PARTNER_ID: string;
}

/** Fake credentials for unit tests — never real Siigo secrets. */
export function createTestEnv(overrides: Partial<TestEnvShape> = {}): Env {
  const env: TestEnvShape = {
    SIIGO_USERNAME: "test-user@example.com",
    SIIGO_ACCESS_KEY: "test-access-key",
    SIIGO_PARTNER_ID: "test-partner",
    ...overrides,
  };

  return env as unknown as Env;
}

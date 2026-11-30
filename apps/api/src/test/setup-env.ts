// Integration tests use a separate database so they never touch demo data.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? `postgres://whitebank:whitebank@localhost:${process.env.WB_TEST_PG_PORT ?? 54329}/whitebank_lending_test`;
process.env.JWT_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
process.env.THROTTLE_LIMIT ??= '100000';
process.env.INTAKE_UPLOAD_LIMIT ??= '100000';
process.env.CUSTOMER_AUTH_LIMIT ??= '100000';
delete process.env.TENCENT_SECRET_ID; delete process.env.TENCENT_SECRET_KEY; // tests always use the simulated eKYC
process.env.STAFF_AUTH_LIMIT ??= '100000';

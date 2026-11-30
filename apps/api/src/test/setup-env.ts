// Integration tests use a separate database so they never touch demo data.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://whitebank:whitebank@localhost:54329/whitebank_lending_test';
process.env.JWT_SECRET = 'test-secret';

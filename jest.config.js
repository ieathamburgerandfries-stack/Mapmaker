/** Unit tests cover the pure logic in src/lib (no React Native needed). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src/lib'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: { module: 'commonjs', esModuleInterop: true, strict: true, target: 'es2020', types: ['jest', 'node'] } }] },
};

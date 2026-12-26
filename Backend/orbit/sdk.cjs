module.exports = process.env.VERCEL
  ? require('../dist/stellar.cjs')
  : require('@stellar/stellar-sdk');

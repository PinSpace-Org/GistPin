export default () => ({
  ipfs: {
    gateway: process.env.IPFS_GATEWAY ?? 'https://gateway.pinata.cloud/ipfs',
  },
});

exports.up = (pgm) => {
  // One active recovery credential per account. Legacy reset_tokens are never redeemed.
  pgm.addColumns("users", {
    auth_version: { type: "integer", notNull: true, default: 0 },
    reset_digest: { type: "text", unique: true },
    reset_expires_at: { type: "timestamptz" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("users", ["auth_version", "reset_digest", "reset_expires_at"]);
};

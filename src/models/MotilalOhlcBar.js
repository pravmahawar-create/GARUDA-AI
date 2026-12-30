"use strict";

const mongoose = require("mongoose");

const MotilalOhlcBarSchema = new mongoose.Schema(
  {
    symbol: { type: String, required: true, trim: true },
    timeframe: { type: String, required: true, trim: true, default: "15m" },
    bucketStart: { type: String, required: true, trim: true },
    open: { type: Number, required: true },
    high: { type: Number, required: true },
    low: { type: Number, required: true },
    close: { type: Number, required: true },
    samples: { type: Number, required: true, default: 1 },
    firstSampleTs: { type: String, default: null },
    lastSampleTs: { type: String, default: null },
    exchange: { type: String, default: "NSE" },
    token: { type: String, default: null },
    dataSource: { type: String, default: "MOTILAL_MOAPI" },
    isBrokerLive: { type: Boolean, default: true },
    isSynthetic: { type: Boolean, default: false }
  },
  {
    timestamps: true,
    collection: "motilal_ohlc_bars"
  }
);

MotilalOhlcBarSchema.index(
  { symbol: 1, timeframe: 1, bucketStart: 1 },
  { unique: true, name: "uniq_motilal_ohlc_bucket" }
);

module.exports =
  mongoose.models.MotilalOhlcBar ||
  mongoose.model("MotilalOhlcBar", MotilalOhlcBarSchema);

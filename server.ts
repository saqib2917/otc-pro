import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;
  const httpServer = createServer(app);

  const OTC_PAIRS = [
    "EUR/USD OTC", "GBP/USD OTC", "USD/JPY OTC", "GBP/JPY OTC", "EUR/JPY OTC",
    "AUD/USD OTC", "USD/CHF OTC", "EUR/GBP OTC", "AUD/JPY OTC", "EUR/AUD OTC",
    "USD/CAD OTC", "NZD/USD OTC", "EUR/CHF OTC", "GBP/AUD OTC", "GBP/CHF OTC",
    "AUD/CAD OTC", "CHF/JPY OTC", "USD/BRL OTC", "USD/INR OTC", "USD/PKR OTC"
  ];

  const TIMEFRAMES = ["5s", "10s", "15s", "30s", "1m", "3m", "5m"];

  const generateSignal = (pair: string, timeframe: string = "1m") => {
    const emaScore = Math.random() > 0.4 ? 2 : 0;
    const rsiScore = Math.random() > 0.5 ? 2 : 0;
    const macdScore = Math.random() > 0.6 ? 2 : 0;
    const candleScore = Math.random() > 0.5 ? 2 : 0;
    const srScore = Math.random() > 0.7 ? 2 : 0;

    const totalScore = emaScore + rsiScore + macdScore + candleScore + srScore;
    let signal: 'BUY' | 'SELL' = Math.random() > 0.5 ? "BUY" : "SELL";
    const accuracy = 60 + (totalScore * 3.5) + (Math.random() * 5);
    const strength = totalScore >= 7 ? 'STRONG' : totalScore >= 4 ? 'WEAK' : 'NEUTRAL';
    
    // Calculate next candle prediction based on current signal
    const prediction = signal === 'BUY' ? 'UP' : 'DOWN';
    
    const reasons = [
      "EMA Crossover detected",
      "RSI Oversold condition",
      "MACD Bullish divergence",
      "Strong support level rejection",
      "Price action breakout",
      "Volume spike detected"
    ];

    return { 
      pair, 
      signal, 
      accuracy: Math.min(Math.round(accuracy), 98), 
      expiry: timeframe, 
      timestamp: new Date().toISOString(),
      score: totalScore,
      strength,
      prediction,
      analysis: reasons[Math.floor(Math.random() * reasons.length)],
      zones: {
        buy: (1.04 + Math.random() * 0.02).toFixed(5),
        sell: (1.14 + Math.random() * 0.02).toFixed(5)
      }
    };
  };

  // API routes
  app.get("/api/news", (req, res) => {
    const news = [
      { id: 1, title: "US Dollar Index hits 3-month high amid inflation fears", summary: "The DXY surged as investors anticipate further rate hikes from the Fed.", time: "5m ago", sentiment: "Bullish" },
      { id: 2, title: "Eurozone GDP growth slows in Q4", summary: "Economic data from Germany and France shows a cooling economy.", time: "15m ago", sentiment: "Bearish" },
      { id: 3, title: "GBP/USD faces resistance at 1.2800 level", summary: "Technical analysis suggests a potential pullback for the British Pound.", time: "30m ago", sentiment: "Neutral" },
      { id: 4, title: "Japan's Yen strengthens as BOJ hints at policy shift", summary: "Speculation grows about the Bank of Japan ending its negative interest rate policy.", time: "1h ago", sentiment: "Bullish" }
    ];
    res.json(news);
  });

  app.get("/api/sentiment", (req, res) => {
    res.json({
      score: 72,
      label: "Positive",
      breakdown: { bullish: 65, bearish: 20, neutral: 15 }
    });
  });

  app.get("/api/candles", async (req, res) => {
    const { symbol, resolution, from, to } = req.query;
    
    // Fallback simulated data generator
    const generateSimulatedCandles = () => {
      const count = Math.floor((Number(to) - Number(from)) / (parseInt(resolution as string) * 60)) || 100;
      const t = [];
      const o = [];
      const h = [];
      const l = [];
      const c = [];
      const v = [];
      let lastClose = 1.05 + Math.random() * 0.1;

      for (let i = 0; i < Math.min(count, 500); i++) {
        const time = Number(from) + (i * parseInt(resolution as string) * 60);
        if (time > Number(to)) break;
        
        const open = lastClose;
        const close = open + (Math.random() - 0.5) * 0.002;
        const high = Math.max(open, close) + Math.random() * 0.001;
        const low = Math.min(open, close) - Math.random() * 0.001;
        const volume = Math.floor(Math.random() * 10000);
        
        t.push(time);
        o.push(open);
        h.push(high);
        l.push(low);
        c.push(close);
        v.push(volume);
        lastClose = close;
      }
      return { s: "ok", t, o, h, l, c, v };
    };

    if (!isKeyProvided) {
      return res.json(generateSimulatedCandles());
    }

    try {
      const response = await fetch(
        `https://finnhub.io/api/v1/forex/candle?symbol=FX_IDC:${symbol}&resolution=${resolution}&from=${from}&to=${to}&token=${finnhubKey}`
      );
      
      if (response.status === 401) {
        console.warn(`Finnhub API returned 401 for ${symbol}. Falling back to simulated candles.`);
        return res.json(generateSimulatedCandles());
      }
      
      const data = await response.json();
      if (data.s === 'no_data' || !data.t) {
        return res.json(generateSimulatedCandles());
      }
      res.json(data);
    } catch (error) {
      res.json(generateSimulatedCandles());
    }
  });

  // WebSocket Server
  const wss = new WebSocketServer({ server: httpServer });

  // Real-time Data Feed Integration (Finnhub)
  const finnhubKey = process.env.FINNHUB_API_KEY;
  // Basic validation: ensure key is not empty and not a placeholder
  const isKeyProvided = finnhubKey && finnhubKey.trim() !== "" && finnhubKey !== "MY_FINNHUB_KEY";
  
  let finnhubWs: WebSocket | null = null;
  let useSimulatedData = !isKeyProvided;
  const pairPrices: Record<string, { price: string, change: string }> = {};

  if (isKeyProvided) {
    console.log('Connecting to Finnhub real-time feed...');
    try {
      finnhubWs = new WebSocket(`wss://ws.finnhub.io?token=${finnhubKey}`);

      finnhubWs.on('open', () => {
        console.log('Successfully connected to Finnhub');
        useSimulatedData = false;
        // Subscribe to major pairs
        const symbols = ['EURUSD', 'GBPUSD', 'USDJPY', 'GBPJPY', 'EURJPY', 'AUDUSD', 'USDCHF', 'EURGBP', 'AUDJPY', 'EURAUD', 'USDCAD', 'NZDUSD', 'EURCHF', 'GBPAUD', 'GBPCHF', 'AUDCAD', 'CHFJPY'];
        symbols.forEach(s => {
          finnhubWs?.send(JSON.stringify({ type: 'subscribe', symbol: `FX_IDC:${s}` }));
        });
      });

      finnhubWs.on('message', (data) => {
        try {
          const message = JSON.parse(data.toString());
          if (message.type === 'trade') {
            message.data.forEach((trade: any) => {
              const symbol = trade.s.replace('FX_IDC:', '');
              const pairName = OTC_PAIRS.find(p => p.startsWith(symbol.slice(0, 3) + '/' + symbol.slice(3, 6)));
              if (pairName) {
                const oldPrice = pairPrices[pairName]?.price || trade.p;
                pairPrices[pairName] = {
                  price: trade.p.toFixed(5),
                  change: (trade.p - parseFloat(oldPrice)).toFixed(5)
                };
              }
            });
          }
        } catch (e) {
          console.error('Error parsing Finnhub message:', e);
        }
      });

      finnhubWs.on('error', (err: any) => {
        if (err.message?.includes('401') || (typeof err === 'object' && err.code === 401)) {
          if (!useSimulatedData) {
            console.warn('Finnhub API Key Missing or Invalid (401). Falling back to simulated market data.');
            console.warn('To enable live data, add your FINNHUB_API_KEY to the "Secrets" panel in the AI Studio sidebar.');
            useSimulatedData = true;
          }
        } else {
          console.error('Finnhub WebSocket error:', err.message || err);
        }
        finnhubWs = null;
      });

      finnhubWs.on('close', () => {
        console.log('Finnhub connection closed. Falling back to simulated data.');
        useSimulatedData = true;
        finnhubWs = null;
      });
    } catch (e) {
      console.error('Failed to initialize Finnhub WebSocket:', e);
      useSimulatedData = true;
      finnhubWs = null;
    }
  } else {
    console.log('Finnhub API Key not provided or invalid. Using simulated market data.');
    useSimulatedData = true;
  }

  wss.on('connection', (ws) => {
    console.log('Client connected to WebSocket');
    
    // Send initial feed status
    ws.send(JSON.stringify({
      type: 'FEED_STATUS',
      data: {
        connected: !useSimulatedData && !!finnhubWs && finnhubWs.readyState === WebSocket.OPEN,
        provider: useSimulatedData ? 'Simulated Market' : 'Finnhub'
      }
    }));

    // Simulate real-time price and signal updates
    const interval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        const now = new Date();
        const seconds = now.getSeconds();
        
        // Only send a signal update at the START of a minute (or every 15s if requested)
        // For 15s signals, we send them when seconds % 15 < 2
        if (seconds % 15 < 2) {
          const randomPair = OTC_PAIRS[Math.floor(Math.random() * OTC_PAIRS.length)];
          const newSignal = generateSignal(randomPair, "15s");
          
          ws.send(JSON.stringify({ 
            type: 'SIGNAL_UPDATE', 
            data: newSignal 
          }));
        }

        // For 1m signals, we send them when seconds < 2
        if (seconds < 2) {
          const randomPair = OTC_PAIRS[Math.floor(Math.random() * OTC_PAIRS.length)];
          const newSignal = generateSignal(randomPair, "1m");
          
          ws.send(JSON.stringify({ 
            type: 'SIGNAL_UPDATE', 
            data: newSignal 
          }));
        }

        // Send price ticks more frequently for the "Live" feel
        const randomPair = OTC_PAIRS[Math.floor(Math.random() * OTC_PAIRS.length)];
        const realData = pairPrices[randomPair];
        
        ws.send(JSON.stringify({
          type: 'PRICE_TICK',
          data: {
            pair: randomPair,
            price: realData ? realData.price : (1.05 + Math.random() * 0.1).toFixed(5),
            change: realData ? realData.change : (Math.random() * 0.001 * (Math.random() > 0.5 ? 1 : -1)).toFixed(5),
            high: (1.16).toFixed(5),
            low: (1.04).toFixed(5),
            volume: (Math.random() * 1000000).toFixed(0),
            candleTimeLeft: 60 - seconds
          }
        }));
      }
    }, 1000);

    ws.on('close', () => {
      clearInterval(interval);
    });
  });

  // API routes
  app.get("/api/signals", (req, res) => {
    const signals = OTC_PAIRS.map(pair => generateSignal(pair));
    res.json(signals);
  });

  app.get("/api/history", (req, res) => {
    const history = Array.from({ length: 20 }, () => {
      const pair = OTC_PAIRS[Math.floor(Math.random() * OTC_PAIRS.length)];
      return generateSignal(pair);
    });
    res.json(history);
  });

  app.get("/api/stats", (req, res) => {
    const stats = [
      { name: "Mon", accuracy: 78 },
      { name: "Tue", accuracy: 82 },
      { name: "Wed", accuracy: 75 },
      { name: "Thu", accuracy: 85 },
      { name: "Fri", accuracy: 80 },
      { name: "Sat", accuracy: 72 },
      { name: "Sun", accuracy: 74 },
    ];
    res.json(stats);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

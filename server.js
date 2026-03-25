
import express from 'express';
import cors from 'cors';
import { open } from 'sqlite';
import sqlite3 from 'sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const app = express();
const PORT = 5000;
const SECRET_KEY = 'your_super_secret_key_veda_ai'; // In production, use env variable

app.use(cors());
app.use(express.json());

// Database setup
let db;

(async () => {
    db = await open({
        filename: './database.sqlite',
        driver: sqlite3.Database
    });

    await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      email TEXT UNIQUE,
      password TEXT
    );

    CREATE TABLE IF NOT EXISTS progress (
      userId INTEGER,
      totalQuizzes INTEGER DEFAULT 0,
      averageScore REAL DEFAULT 0,
      weakTopics TEXT DEFAULT '[]',
      FOREIGN KEY(userId) REFERENCES users(id)
    );
  `);
    console.log('Database connected and initialized.');
})();

// Helper to authenticate token
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.sendStatus(401);

    jwt.verify(token, SECRET_KEY, (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
};

// Routes

// Register
app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await db.run(
            'INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
            [name, email, hashedPassword]
        );
        const userId = result.lastID;

        // Initialize progress
        await db.run(
            'INSERT INTO progress (userId, totalQuizzes, averageScore, weakTopics) VALUES (?, 0, 0, ?)',
            [userId, JSON.stringify([])]
        );

        const token = jwt.sign({ id: userId, email }, SECRET_KEY);
        res.json({ token, user: { id: userId, name, email, progress: { totalQuizzes: 0, averageScore: 0, weakTopics: [] } } });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint failed')) {
            return res.status(400).json({ error: 'Email already exists' });
        }
        res.status(500).json({ error: error.message });
    }
});

// Login
app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
        if (!user) return res.status(400).json({ error: 'User not found' });

        if (await bcrypt.compare(password, user.password)) {
            const token = jwt.sign({ id: user.id, email: user.email }, SECRET_KEY);
            const progress = await db.get('SELECT * FROM progress WHERE userId = ?', [user.id]);

            // Parse weakTopics if it exists
            if (progress && progress.weakTopics) {
                progress.weakTopics = JSON.parse(progress.weakTopics);
            }

            res.json({ token, user: { id: user.id, name: user.name, email: user.email, progress } });
        } else {
            res.status(400).json({ error: 'Invalid password' });
        }
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Update Progress
app.post('/api/user/progress', authenticateToken, async (req, res) => {
    const { totalQuizzes, averageScore, weakTopics } = req.body;
    const userId = req.user.id;

    try {
        await db.run(
            `UPDATE progress 
       SET totalQuizzes = ?, averageScore = ?, weakTopics = ? 
       WHERE userId = ?`,
            [totalQuizzes, averageScore, JSON.stringify(weakTopics), userId]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get User Data (on refresh)
app.get('/api/user/me', authenticateToken, async (req, res) => {
    try {
        const user = await db.get('SELECT id, name, email FROM users WHERE id = ?', [req.user.id]);
        if (!user) return res.status(404).json({ error: 'User not found' });

        const progress = await db.get('SELECT * FROM progress WHERE userId = ?', [req.user.id]);

        if (progress && progress.weakTopics) {
            progress.weakTopics = JSON.parse(progress.weakTopics);
        }

        res.json({ user: { ...user, progress } });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

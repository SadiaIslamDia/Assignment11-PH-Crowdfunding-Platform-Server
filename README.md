# FundCraft — Crowdfunding Platform Server

Backend REST API for **FundCraft**, a role-based crowdfunding platform built with Node.js, Express, and MongoDB.

## Features

- Role-based JWT authentication and authorization (`Supporter`, `Creator`, `Admin`)
- Automatic default credit allocation on registration (`50` credits for Supporter, `20` credits for Creator)
- Campaign lifecycle management with Admin approval workflow (`pending` -> `approved` / `rejected`)
- MongoDB aggregation pipeline for campaign search, category filtering, and sorting
- Contribution submission, creator review (approve/reject), and automatic credit refunds
- Stripe payment intent integration for Supporter credit packages (`100`, `300`, `800`, `1500` credits)
- Creator withdrawal system (`20 Credits = $1`, minimum `200 credits`) with Admin payout approval
- Real-time notification persistence for contributions, campaigns, and withdrawals
- Campaign reporting and Admin moderation (suspend or delete)
- Vercel-ready serverless Express configuration (`vercel.json`)

## Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```env
PORT=5000
MONGODB_URI=your_mongodb_connection_string
DB_NAME=fundcraft_db
JWT_SECRET=your_jwt_secret
STRIPE_SECRET_KEY=your_stripe_secret_key
ADMIN_NAME=Platform Admin
ADMIN_EMAIL=admin@fundcraft.com
ADMIN_PASSWORD=Admin@1234
CLIENT_URL=http://localhost:5173
```

## Running Locally

```bash
npm install
npm run dev
```

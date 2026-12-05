# 🏫 SRI MOURYA RURAL EDUCATION TRUST

**Kalika Kendra Management System** — A comprehensive web application for managing rural education centers (Kalika Kendras), student performance, finances, meetings, and daily operations.

![Node.js](https://img.shields.io/badge/Node.js-18+-green) ![Express](https://img.shields.io/badge/Express-4.x-blue) ![SQLite](https://img.shields.io/badge/SQLite-3-lightblue) ![Bootstrap](https://img.shields.io/badge/Bootstrap-5.3-purple)

---

## ✨ Features

### 📚 Kalika Kendra Management
- Add, edit, and manage multiple education centers
- Track center details: location (Gram, Taluka, Jilla), teacher info, contact & bank/UPI details
- Activate/deactivate centers
- View per-center dashboards with students, photos, salary history, and expenses

### 👨‍🎓 Student Management
- Enroll and manage students across all centers
- Track student profiles: name, parents, class, age, gender
- **Monthly Performance Tracking**: Test scores, grades (auto-calculated A-F), attendance
- **Bulk Performance Entry**: Enter scores for all students in a kendra at once
- Performance history with charts and statistics

### 💰 Finance & Expense Management
- Track all expenses by category: Salary, Travel, Food, Stationery, Resources, Meeting, Other
- Voucher/receipt image upload
- **Salary Management**: Track payments with status (Pending/Paid/Partial)
- Signature confirmation tracking
- Monthly financial summaries with charts
- Filter by month, year, category, and kendra

### 📋 Monthly Reports (PDF Download)
- **Kendra Report**: Student performance and topics, learning resources, expenses, teacher attendance and salary status, plus monthly meeting details, speakers, and photos. Meeting records are trust-wide because they are not currently linked to individual kendras.
- **Monthly Summary**: All-kendra monthly review of monthly expenses (teacher salary, coordinator salary, other expenses, total), teacher attendance and payment, resources, activities, and photo records.
- **Trust Overview Report**: All centers summary, meetings, overall performance
- Download as professionally formatted PDF

### 🤝 Meeting Management (MOM)
- Record monthly meetings with agenda, minutes, and summary
- Track guest speakers with their speeches and topics
- Upload multiple meeting photos
- Attach resource papers and documents

### 📸 Photo Management
- Teachers upload daily kendra photos for monitoring
- Photo gallery with filters (kendra, date, days)
- Meeting photo uploads
- 30-day active display with backup information
- Click-to-enlarge with lightbox view

### 🔐 User Authentication & Roles
- **Admin**: Full access to all features
- **Teacher**: Manage their assigned kendra, upload photos, enter performance
- **Viewer**: Read-only access to dashboards and reports

### 📊 Dashboard
- Real-time statistics: Active kendras, total students, monthly expenses, pending salaries
- Expense breakdown chart
- Quick action buttons
- Recent photos and meeting overview

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) version 18 or higher
- npm (comes with Node.js)

### Installation

1. **Clone the repository**
```bash
git clone https://github.com/YOUR_USERNAME/sri-mourya-trust.git
cd sri-mourya-trust
```

2. **Install dependencies**
```bash
npm install
```

3. **Configure environment**
```bash
cp .env.example .env
# Edit .env with your settings
```

4. **Start the application**
```bash
npm start
```

5. **Open in browser**
```
http://localhost:3000
```

### Default Login Credentials
| Role | Username | Password |
|------|----------|----------|
| Admin | `admin` | `admin123` |
| Teachers (33 accounts) | See [teacher login credentials](./MEMBER_EXPENSE_WORKFLOW.md#teacher-login-credentials) | Name followed by `@123` |

> ⚠️ **Important**: Change the default passwords after first login!

---

## 📁 Project Structure

```
SRI_MOU/
├── server.js              # Express application entry point
├── package.json           # Dependencies and scripts
├── .env                   # Environment variables (not in git)
├── database/
│   └── setup.js           # SQLite database schema & seed data
├── middleware/
│   └── auth.js            # Authentication middleware
├── routes/
│   ├── auth.js            # Login, register, password change
│   ├── dashboard.js       # Main dashboard
│   ├── kendra.js          # Kalika Kendra CRUD
│   ├── students.js        # Student management & performance
│   ├── finance.js         # Expenses & salary management
│   ├── meetings.js        # Meeting management (MOM)
│   ├── photos.js          # Photo gallery & uploads
│   └── reports.js         # PDF report generation
├── views/
│   ├── partials/          # Header, footer templates
│   ├── kendra/            # Kendra list, form, detail views
│   ├── students/          # Student views & performance forms
│   ├── finance/           # Expense & salary views
│   ├── meetings/          # Meeting views
│   ├── photos/            # Photo gallery views
│   └── reports/           # Report generator views
└── public/
    ├── css/style.css      # Custom styles
    ├── js/app.js          # Client-side JavaScript
    └── uploads/           # Uploaded photos & documents
```

---

## 🛠️ Tech Stack

| Component | Technology |
|-----------|-----------|
| Backend | Node.js + Express.js |
| Database | SQLite (via better-sqlite3) |
| Views | EJS Templates |
| CSS | Bootstrap 5.3 |
| Icons | Font Awesome 6 + Bootstrap Icons |
| Charts | Chart.js |
| PDF | PDFKit |
| File Upload | Multer |
| Auth | bcryptjs + Express Sessions |

---

## 📱 Responsive Design

The application is fully responsive and works on:
- 🖥️ Desktop computers
- 💻 Laptops
- 📱 Tablets
- 📱 Mobile phones

---

## 🔧 Configuration

Edit the `.env` file:

```env
PORT=3000                              # Server port
SESSION_SECRET=your-secret-key         # Session encryption key
ADMIN_USERNAME=admin                   # Initial admin username
ADMIN_PASSWORD=admin123                # Initial admin password
```

---

## 📄 Monthly Report Checklist

The system covers all points from the monthly reporting requirements:

1. ✅ Number of active Kalika Kendras
2. ✅ Number of students per kendra
3. ✅ Honorary/salary payment with signature confirmation
4. ✅ Vouchers for all expenditure (with image upload)
5. ✅ Student topics covered + test papers + grade assignment
6. ✅ Resource papers from monthly meetings (upload & attach)
7. ✅ Guest speakers, photos, and speech summaries

---

## 🤝 Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## 📜 License

This project is developed for **SRI MOURYA RURAL EDUCATION TRUST** for managing their Kalika Kendra operations.

---

## 📞 Support

For any issues or feature requests, please open an issue on GitHub or contact the Trust administration.

---

*Built with ❤️ for rural education in Karnataka, India*

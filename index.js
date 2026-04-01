const express = require('express');
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 5000;

// 1. Middleware - Updated for Production
app.use(cors({
    origin: [
        "http://localhost:5173", 
        "http://localhost:5174", 
        "https://alordishafoundation-75534.web.app/", 
        "https://alordishafoundation.org"
    ],
    credentials: true
}));
app.use(express.json());

// 2. MongoDB Setup - Use Process.Env for security
const uri = process.env.MONGODB_URI || `mongodb://alordisha_xyz:alordisha_xyz@ac-p7zq2ke-shard-00-00.wfnasx3.mongodb.net:27017,ac-p7zq2ke-shard-00-01.wfnasx3.mongodb.net:27017,ac-p7zq2ke-shard-00-02.wfnasx3.mongodb.net:27017/?ssl=true&replicaSet=atlas-xsl2s8-shard-0&authSource=admin&appName=Cluster0`;

const client = new MongoClient(uri, {
    serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true }
});

// Global Collections
let registrationsCollection, donationsCollection, servicesCollection, blogsCollection, bannersCollection, photosCollection, projectsCollection, bloodRequestsCollection;

async function run() {
    try {
        // Vercel handles connection reuse, so we don't strictly need await client.connect() here in some cases, 
        // but keeping it for compatibility.
        const database = client.db("alorDishaDB");

        registrationsCollection = database.collection("registrations");
        donationsCollection = database.collection("donations");
        servicesCollection = database.collection("services");
        blogsCollection = database.collection("blogs");
        bannersCollection = database.collection("banners");
        photosCollection = database.collection("photos");
        projectsCollection = database.collection("projects");
        bloodRequestsCollection = database.collection("blood_requests");

        console.log("✅ Alor Disha DB Connected");
    } catch (error) { 
        console.error("❌ MongoDB Connection Error:", error); 
    }
}
run().catch(console.dir);

app.get('/', (req, res) => res.send('🚀 Alor Disha API is LIVE'));

/** 1. ADMIN STATS */
app.get('/admin-stats', async (req, res) => {
    try {
        const totalMembers = await registrationsCollection.countDocuments({ type: 'member' });
        const totalServices = await registrationsCollection.countDocuments({ type: 'service' });
        const approvedServices = await registrationsCollection.countDocuments({ type: 'service', status: 'approved' });
        const pendingDonations = await donationsCollection.countDocuments({ status: 'pending' });
        const approvedDonations = await donationsCollection.find({ status: 'approved' }).toArray();
        const totalDonationAmount = approvedDonations.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
        res.send({ totalMembers, totalServices, approvedServices, pendingDonations, totalDonationAmount });
    } catch (e) { res.status(500).send(e); }
});

/** 2. MEMBER & WARRIOR DASHBOARD STATS */
app.get('/my-stats/:email', async (req, res) => {
    try {
        const email = req.params.email;
        const user = await registrationsCollection.findOne({ email });
        const userDonations = await donationsCollection.find({ donorEmail: email, status: 'approved' }).toArray();
        const totalImpactFund = userDonations.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
        
        res.send({ 
            myRequests: await registrationsCollection.countDocuments({ email, type: 'service' }),
            servicesReceived: await registrationsCollection.countDocuments({ email, type: 'service', status: 'approved' }),
            myDonations: userDonations.length, 
            totalImpactFund,
            bloodDonationCount: user?.donationCount || 0,
            lastDonationDate: user?.lastDonationDate || null,
            bloodGroup: user?.bloodGroup || null,
            role: user?.role || 'Member'
        });
    } catch (error) { res.status(500).send(error); }
});

/** 3. BLOOD WARRIOR SCAN & ELIGIBILITY */
app.get('/search-donors', async (req, res) => {
    try {
        const { bloodGroup, district } = req.query;
        const cooldownDate = new Date();
        cooldownDate.setDate(cooldownDate.getDate() - 120); 

        const query = { 
            bloodGroup: { $regex: new RegExp(`^${bloodGroup.replace('+', '\\+')}$`, 'i') },
            status: 'approved',
            district: { $regex: new RegExp(`^${district}$`, 'i') },
            $or: [
                { lastDonationDate: { $lte: cooldownDate.toISOString() } },
                { lastDonationDate: { $exists: false } },
                { lastDonationDate: null }
            ]
        };
        
        const result = await registrationsCollection.find(query).project({ 
            name: 1, district: 1, bloodGroup: 1, photoURL: 1, lastDonationDate: 1, donationCount: 1 
        }).toArray();
        res.send(result);
    } catch (error) { res.status(500).send(error); }
});

app.get('/matching-requests/:bloodGroup', async (req, res) => {
    try {
        const bg = req.params.bloodGroup;
        const result = await bloodRequestsCollection.find({ 
            bloodGroup: { $regex: new RegExp(`^${bg.replace('+', '\\+')}$`, 'i') },
            status: 'approved' 
        }).toArray();
        res.send(result);
    } catch (e) { res.status(500).send(e); }
});

/** 4. RECORD SUCCESSFUL DONATION */
app.patch('/complete-donation/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const result = await registrationsCollection.updateOne(
            { _id: new ObjectId(id) },
            { 
                $set: { lastDonationDate: new Date().toISOString() },
                $inc: { donationCount: 1 } 
            }
        );
        res.send(result);
    } catch (e) { res.status(500).send(e); }
});

/** 5. BLOOD REQUESTS */
app.post('/blood-request', async (req, res) => {
    res.send(await bloodRequestsCollection.insertOne({ ...req.body, status: 'pending', createdAt: new Date().toISOString() }));
});

app.get('/blood-requests', async (req, res) => {
    res.send(await bloodRequestsCollection.find().sort({ _id: -1 }).toArray());
});

/** 6. CMS & GENERAL ROUTES */
app.get('/projects', async (req, res) => res.send(await projectsCollection.find().sort({ _id: -1 }).toArray()));
app.post('/projects', async (req, res) => res.send(await projectsCollection.insertOne(req.body)));

app.get('/blogs', async (req, res) => res.send(await blogsCollection.find().sort({ createdAt: -1 }).toArray()));
app.post('/blogs', async (req, res) => res.send(await blogsCollection.insertOne({ ...req.body, createdAt: new Date().toISOString() })));

app.get('/banners', async (req, res) => res.send(await bannersCollection.find().sort({ _id: -1 }).toArray()));
app.post('/banners', async (req, res) => res.send(await bannersCollection.insertOne(req.body)));

app.get('/photos', async (req, res) => res.send(await photosCollection.find().sort({ _id: -1 }).toArray()));
app.post('/photos', async (req, res) => res.send(await photosCollection.insertOne(req.body)));

app.get('/services', async (req, res) => res.send(await servicesCollection.find().toArray()));
app.post('/services', async (req, res) => res.send(await servicesCollection.insertOne(req.body)));

app.get('/registrations', async (req, res) => {
    const { email } = req.query;
    let query = email ? { email } : {};
    res.send(await registrationsCollection.find(query).sort({ _id: -1 }).toArray());
});

app.post('/registrations', async (req, res) => {
    res.send(await registrationsCollection.insertOne({ ...req.body, status: 'pending', createdAt: new Date().toISOString() }));
});

app.get('/donations', async (req, res) => {
    const { email } = req.query;
    let query = email ? { donorEmail: email } : {};
    res.send(await donationsCollection.find(query).sort({ _id: -1 }).toArray());
});

app.post('/donations', async (req, res) => {
    const amount = parseFloat(req.body.amount);
    res.send(await donationsCollection.insertOne({ ...req.body, amount, status: 'pending', date: new Date().toISOString() }));
});

/** 7. UNIFIED STATUS HANDLERS */
app.patch('/update-status/:collection/:id', async (req, res) => {
    try {
        const { collection, id } = req.params;
        const target = (collection === 'donations') ? donationsCollection : (collection === 'blood_requests') ? bloodRequestsCollection : registrationsCollection;
        const result = await target.updateOne({ _id: new ObjectId(id) }, { $set: { status: req.body.status } });
        res.send(result);
    } catch (e) { res.status(500).send(e); }
});

app.delete('/delete-item/:collection/:id', async (req, res) => {
    try {
        const { collection, id } = req.params;
        const collectionMap = { donations: donationsCollection, services: servicesCollection, blogs: blogsCollection, banners: bannersCollection, photos: photosCollection, projects: projectsCollection, registrations: registrationsCollection, blood_requests: bloodRequestsCollection };
        const target = collectionMap[collection] || registrationsCollection;
        res.send(await target.deleteOne({ _id: new ObjectId(id) }));
    } catch (e) { res.status(500).send(e); }
});

// Important: For Vercel, we export the app instead of calling app.listen inside the logic
module.exports = app;

// Local development fallback
if (process.env.NODE_ENV !== 'production') {
    app.listen(port, () => console.log(`🚀 Local Server on port ${port}`));
}
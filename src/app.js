import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import healthRoutes from './routes/health.routes.js';
import hospitalRoutes from './routes/hospital.routes.js';
import branchRoutes from './routes/branch.routes.js';
import staffRoutes from './routes/staff.routes.js';
import patientRoutes from './routes/patient.routes.js';


const app = express();

// Security-related HTTP headers
app.use(helmet());

// Parse JSON request bodies
app.use(express.json({ limit: '1mb' }));

// Temporary development CORS configuration.
// We will restrict this to our frontend origin before frontend integration.
app.use(cors());

// Basic health-check endpoint
app.get('/api/health', (req, res) => {
res.status(200).json({
success: true,
message: 'One Patient – One View API is running',
timestamp: new Date().toISOString()
});
});

app.use('/api/health', healthRoutes);
app.use('/api/hospitals', hospitalRoutes);
app.use('/api/hospitals', branchRoutes);
app.use('/api/hospitals', staffRoutes);
app.use('/api/patients', patientRoutes);
 

// Handle unknown routes
app.use((req, res) => {
res.status(404).json({
success: false,
message: 'API endpoint not found'
});
});

export default app;

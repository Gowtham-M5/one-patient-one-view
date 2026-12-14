import 'dotenv/config';
import app from './app.js';

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
console.log(`One Patient – One View API running on port ${PORT}`);
});

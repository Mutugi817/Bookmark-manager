import mongoose from 'mongoose';

async function connectDB(mongoUri) {
    if (!mongoUri) {
        throw new Error('MONGODB_URI is required');
    }

    mongoose.set('strictQuery', true);
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB');
}


export default connectDB;
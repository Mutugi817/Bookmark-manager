import mongoose from 'mongoose';

function isValidHttpUrl(value) {
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

const bookmarkSchema = new mongoose.Schema({
    url: {
        type: String,
        required: [true, 'URL is required'],
        trim: true,
        maxlength: [2048, 'URL is too long'],
        validate: {
            validator: isValidHttpUrl,
            message: 'URL must start with http:// or https://'
        }
    },
    title: {
        type: String,
        required: [true, 'Title is required'],
        trim: true,
        minlength: [200, 'Title must be 200 characters or fewer']
    },
    tags: {
        type: [String], // Array of strings
        default: [],
        set: (tags) => {
            if (!Array.isArray(tags)) return [];
            const normalized = tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 15);
        return [...new Set(normalized)]
        }
    },
    notes: {
        type: String,
        trim: true,
        maxlength: [2000, "Notes must be 2000 characters or fewer"],
        default: ''
    },
    isRead: {
        type: Boolean,
        default: false
    }
}, { timestamps: true })

bookmarkSchema.index({
    title: 'text',
    notes: 'text',
    tags: 'text'
})

bookmarkSchema.index({
    isRead: 1,
    createdAt: -1
})


bookmarkSchema.index({
    tags: 1
})

const bookmarkModel = mongoose.model('Bookmark', bookmarkSchema)

export default bookmarkModel
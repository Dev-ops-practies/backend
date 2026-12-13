const express = require('express');
const prisma = require('../utils/prisma');
const { sendValidationError } = require('../utils/validation-response');
const { authenticate } = require('../middleware/auth');
const { taskSchema, updateTaskSchema, taskQuerySchema } = require('../utils/validation');

const router = express.Router();

const taskFields = {
  id: true,
  title: true,
  description: true,
  status: true,
  dueDate: true,
  createdAt: true,
  updatedAt: true,
};

async function findOwnedTask(id, userId) {
  return prisma.task.findFirst({ where: { id, userId } });
}

// Apply authentication middleware to all task routes
router.use(authenticate);

// Get all tasks for the authenticated user
router.get('/', async (req, res) => {
  try {
    // Validate query parameters
    const { status, sortBy, sortOrder, page, limit } = taskQuerySchema.parse(req.query);

    // Build where clause
    const where = {
      userId: req.user.id,
    };

    if (status !== 'all') {
      where.status = status.toUpperCase();
    }

    // Build orderBy clause
    const orderBy = {};
    orderBy[sortBy] = sortOrder;

    // Calculate pagination
    const skip = (page - 1) * limit;

    // Get tasks with pagination
    const [tasks, totalCount] = await Promise.all([
      prisma.task.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: taskFields,
      }),
      prisma.task.count({ where }),
    ]);

    const totalPages = Math.ceil(totalCount / limit);

    res.json({
      tasks,
      pagination: {
        currentPage: page,
        totalPages,
        totalCount,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return sendValidationError(res, error, 'Invalid query parameters');
    }

    console.error('Get tasks error:', error);
    res.status(500).json({ error: 'Failed to fetch tasks' });
  }
});

// Get a single task by ID
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const task = await prisma.task.findFirst({
      where: {
        id,
        userId: req.user.id,
      },
      select: taskFields,
    });

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    res.json(task);
  } catch (error) {
    console.error('Get task error:', error);
    res.status(500).json({ error: 'Failed to fetch task' });
  }
});

// Create a new task
router.post('/', async (req, res) => {
  try {
    // Validate input
    const validatedData = taskSchema.parse(req.body);
    const { title, description, dueDate } = validatedData;

    const task = await prisma.task.create({
      data: {
        title,
        description,
        dueDate: dueDate ? new Date(dueDate) : null,
        userId: req.user.id,
      },
      select: taskFields,
    });

    res.status(201).json({
      message: 'Task created successfully',
      task,
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return sendValidationError(res, error);
    }

    console.error('Create task error:', error);
    res.status(500).json({ error: 'Failed to create task' });
  }
});

// Update a task
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Validate input
    const validatedData = updateTaskSchema.parse(req.body);

    // Check if task exists and belongs to user
    const existingTask = await findOwnedTask(id, req.user.id);

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Prepare update data
    const updateData = {};
    if (validatedData.title !== undefined) updateData.title = validatedData.title;
    if (validatedData.description !== undefined) updateData.description = validatedData.description;
    if (validatedData.status !== undefined) updateData.status = validatedData.status;
    if (validatedData.dueDate !== undefined) {
      updateData.dueDate = validatedData.dueDate ? new Date(validatedData.dueDate) : null;
    }

    const task = await prisma.task.update({
      where: { id },
      data: updateData,
      select: taskFields,
    });

    res.json({
      message: 'Task updated successfully',
      task,
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return sendValidationError(res, error);
    }

    console.error('Update task error:', error);
    res.status(500).json({ error: 'Failed to update task' });
  }
});

// Toggle task status
router.patch('/:id/toggle', async (req, res) => {
  try {
    const { id } = req.params;

    // Check if task exists and belongs to user
    const existingTask = await findOwnedTask(id, req.user.id);

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const newStatus = existingTask.status === 'PENDING' ? 'COMPLETED' : 'PENDING';

    const task = await prisma.task.update({
      where: { id },
      data: { status: newStatus },
      select: taskFields,
    });

    res.json({
      message: 'Task status updated successfully',
      task,
    });
  } catch (error) {
    console.error('Toggle task error:', error);
    res.status(500).json({ error: 'Failed to toggle task status' });
  }
});

// Delete a task
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Check if task exists and belongs to user
    const existingTask = await findOwnedTask(id, req.user.id);

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    await prisma.task.delete({
      where: { id },
    });

    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    console.error('Delete task error:', error);
    res.status(500).json({ error: 'Failed to delete task' });
  }
});

module.exports = router;
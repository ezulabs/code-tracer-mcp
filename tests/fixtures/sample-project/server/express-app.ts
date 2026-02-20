import { AuthService } from '../src/services/auth-service';

const authService = new AuthService();

const app = {
  get: (path: string, handler: Function) => {},
  post: (path: string, handler: Function) => {},
};

app.get('/api/health', (req: any, res: any) => {
  res.json({ status: 'ok' });
});

app.post('/api/login', async (req: any, res: any) => {
  const user = await authService.login(req.body.email, req.body.password);
  res.json(user);
});

export default app;

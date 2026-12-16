const app = require('./app');
const port = process.env.PORT || 4000;
app.listen(port, () => {
  console.log(`PGVERSE API on http://localhost:${port}`);
  require('./jobs').start();
});

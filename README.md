<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Archivos de estiramiento y movilidad

`POST /api/mobility-exercises/files` requiere un token JWT y recibe un único
campo `file` en `multipart/form-data`. Admite PDF, JPEG, PNG y WebP de hasta
5 MiB (5 242 880 bytes). El tipo MIME debe coincidir con la firma del archivo.

```bash
curl "$API_URL/api/mobility-exercises/files" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@movilidad.pdf"
```

La API responde con `201 Created`. Devuelve el `id` del archivo y su URL
pública en R2.

```json
{
  "id": "9b1f3c2e-4d5a-4f6b-8c7d-0e1f2a3b4c5d",
  "url": "https://cdn.example.com/mobility-exercises/05d506f2-ee8a-479b-aa7e-92b75bc4608d.pdf",
  "mimeType": "application/pdf"
}
```

Cada subida crea una fila en `mobility_exercise_files` con el usuario dueño y
la clave del objeto en R2. El cliente debe conservar el `id` para poder borrar
el archivo después. Cualquier persona con el enlace puede abrirlo. Los errores
de formato devuelven `400`, la falta de autenticación devuelve `401` y los
archivos demasiado grandes devuelven `413`.

`GET /api/mobility-exercises/files` devuelve los archivos del usuario
autenticado, del más reciente al más antiguo. Sirve para mostrarlos en el
front: la `url` se abre directamente (por ejemplo, en un `<Image>` o un visor de
PDF), y el `mimeType` indica si es una imagen o un PDF.

```bash
curl "$API_URL/api/mobility-exercises/files" \
  -H "Authorization: Bearer $TOKEN"
```

```json
[
  {
    "id": "9b1f3c2e-4d5a-4f6b-8c7d-0e1f2a3b4c5d",
    "url": "https://cdn.example.com/mobility-exercises/05d506f2-ee8a-479b-aa7e-92b75bc4608d.pdf",
    "mimeType": "application/pdf",
    "sizeBytes": 183204,
    "createdAt": "2026-12-21T15:51:22.000Z"
  }
]
```

`GET /api/mobility-exercises/files/:id` devuelve un solo archivo con los mismos
campos. Si el `id` no existe o es de otro usuario, la API responde `404`.

`DELETE /api/mobility-exercises/files/:id` borra la fila y el objeto en R2, y
responde `204 No Content`. Solo el dueño puede borrar un archivo: si el `id` no
existe o es de otro usuario, la API responde `404`.

```bash
curl -X DELETE "$API_URL/api/mobility-exercises/files/$FILE_ID" \
  -H "Authorization: Bearer $TOKEN"
```

## Project setup

```bash
$ yarn install
```

## Compile and run the project

```bash
# development
$ yarn run start

# watch mode
$ yarn run start:dev

# production mode
$ yarn run start:prod
```

## Run tests

```bash
# unit tests
$ yarn run test

# e2e tests
$ yarn run test:e2e

# test coverage
$ yarn run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ yarn install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
